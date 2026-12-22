/**
 * Exchange the Firestarter OR's twin gun pod for the OE's original
 * forearm and closed fist at the shared upper-arm casting.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Triangle, Vector3 } from 'three';

import type { IFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import type { ISectionCut } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  applyFrame,
  frameErrors,
  invertFrame,
  moduleToParent,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { galleryCutPlan } from './cuts';
import type { IHeldTool } from './heldTool';
import type { IRetractedPlacement } from './retractedBracket';
import type { IPodWitness } from './slidingForearm';
import type { IGalleryGeometry } from './types';

import { heldArmPlan } from './heldArm';
import {
  raisedArmGroups,
  raisedSwordArm,
  raisedSwordCuts,
} from './raisedSword';
import { armClearance, joinReplacementArm } from './replacementArm';
import { shellSkin } from './shellSkin';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';
import { inToolHand } from './toolGrip';

type Body = IHeldTool['body'];
type Shell = IStripMesh['shells'][number];

export interface ISwordPodWitness extends IPodWitness {
  readonly pins: readonly IPodWitness['upper'][];
}
interface ISwordPlacement extends Omit<IRetractedPlacement, 'supportShells'> {
  readonly body: Body;
  readonly swordPod: ISwordPodWitness;
  readonly supportShells: readonly number[];
}

function surface(mesh: IStripMesh, shell: Shell) {
  const tri = new Triangle(),
    point = new Vector3(),
    center = new Vector3();
  let area = 0;
  for (const t of shell.triangles) {
    for (const [i, v] of [tri.a, tri.b, tri.c].entries())
      v.fromArray(mesh.positions, 3 * mesh.indices[t * 3 + i]);
    const weight = tri.getArea();
    center.addScaledVector(tri.getMidpoint(point), weight);
    area += weight;
  }
  return { center: center.divideScalar(area), area };
}

function largest(parts: readonly Shell[]) {
  return parts.reduce((a, b) => (span(a, 1) > span(b, 1) ? a : b));
}

/** The two end pins define the casting's long axis and the direction
 * from its surface centroid to their midpoint defines roll. Keep the
 * middle pin independent so a moved ornament cannot certify its own fit. */
function casting(mesh: IStripMesh, arm: readonly Shell[]) {
  const upper = largest(arm);
  const pins = arm.filter((s) => s !== upper).sort((a, b) => a.lo[2] - b.lo[2]);
  if (pins.length !== 3 || pins.some((s) => span(s, 1) >= span(upper, 1) / 4))
    return;
  const { center, area } = surface(mesh, upper);
  const low = surface(mesh, pins[0]).center,
    high = surface(mesh, pins[2]).center;
  const forward = low.clone().lerp(high, 0.5).sub(center).normalize();
  const up = high.sub(low);
  up.addScaledVector(forward, -up.dot(forward)).normalize();
  const frame = {
    origin: center.toArray(),
    forward: forward.toArray(),
    up: up.toArray(),
    scale: Math.sqrt(area),
  };
  if (!frameErrors(frame).length && forward.x < 0 && up.z > 0)
    return { mesh, upper, pins, frame };
}
type Casting = NonNullable<ReturnType<typeof casting>>;

/** Check all four surfaces in both directions. The pins on the board
 * may be separate from the casting, so shell contact alone is insufficient. */
function matches(a: Casting, b: Casting, frame: IFrame, level: MountLevel) {
  const tolerance =
    span(b.upper, 1) * (level === MountLevel.Studio ? 0.005 : 0.03);
  const targets = [b.upper, ...b.pins];
  return [a.upper, ...a.pins].every((part, i) => {
    const near = shellSkin(b.mesh, targets[i]),
      seen = new Set<number>();
    for (const t of part.triangles)
      for (let j = 0; j < 3; j++) {
        const index = a.mesh.indices[t * 3 + j];
        if (seen.has(index)) continue;
        seen.add(index);
        const v = new Vector3().fromArray(a.mesh.positions, 3 * index);
        if (!near(new Vector3(...applyFrame(frame, v.toArray())), tolerance))
          return false;
      }
    return seen.size > 0;
  });
}

/** The OR's empty pod has a cuff, underside pin, shroud and two sleeves.
 * All five touch the cuff directly. Only the two laser inserts can leave
 * during ranged stripping, so all five witnesses must replay afterwards. */
function podOn(body: Body, armed: boolean) {
  const mesh = stripMesh(body, G.Upper),
    parts = raisedArmGroups(mesh, body);
  if (
    !parts ||
    parts.forearm.length !== 2 ||
    parts.hand.length !== (armed ? 5 : 3)
  )
    return;
  const target = casting(mesh, parts.arm);
  if (!target) return;
  const cuff = largest(parts.forearm),
    shoulder = largest(parts.shoulder),
    links = new ShellContacts(mesh);
  const pod = [...parts.forearm, ...parts.hand],
    near = links.neighbors(cuff.id);
  const retained = pod.filter((s) => s === cuff || near.includes(s.id));
  if (
    retained.length !== 5 ||
    !near.includes(target.upper.id) ||
    !links.neighbors(target.upper.id).includes(shoulder.id) ||
    pod.some((s) =>
      links
        .neighbors(s.id)
        .some(
          (i) =>
            !pod.includes(mesh.shells[i]) &&
            (s !== cuff || i !== target.upper.id),
        ),
    )
  )
    return;
  const witness: ISwordPodWitness = {
    upper: shellWitness(target.upper),
    shoulder: shellWitness(shoulder),
    pins: target.pins.map(shellWitness),
    removed: retained.map(shellWitness),
  };
  return { target, pod, cuff, witness };
}

function join(
  body: Body,
  arm: NonNullable<ReturnType<typeof podOn>>,
  supports: Body,
  tool: Body,
) {
  const edit = new StripEdits(arm.target.mesh);
  if (!edit.remove(arm.pod.flatMap((s) => s.triangles))) return;
  return joinReplacementArm(
    edit.apply(body),
    arm.witness.upper,
    supports,
    tool,
  );
}

export function fitSwordForearm(
  carrier: Body,
  raw: Body,
  level: MountLevel,
  donor: IHeldTool,
): ISwordPlacement | undefined {
  if (donor.owner !== S.LEFT_HAND || donor.equipmentId !== 'sword') return;
  const arm = podOn(carrier, true),
    mesh = stripMesh(donor.body, G.Upper),
    parts = raisedSwordArm(mesh, donor.body, donor.tool);
  if (!arm || !parts) return;
  const source = casting(mesh, parts.arm);
  if (!source) return;
  const { target } = arm,
    sourceToFit = moduleToParent(target.frame, source.frame);
  if (
    frameErrors(sourceToFit).length ||
    !matches(source, target, sourceToFit, level) ||
    !matches(target, source, invertFrame(sourceToFit), level)
  )
    return;
  const original = stripMesh(raw, G.Upper),
    items = [...parts.forearm, ...parts.hand];
  const supportShells = items.map(
    (s) => witnessedShell(original, shellWitness(s))?.id,
  );
  const edit = new StripEdits(mesh);
  if (
    !supportShells.every(
      (id): id is number => id !== undefined && id !== donor.shell,
    ) ||
    new Set(supportShells).size !== items.length ||
    !edit.remove(items.flatMap((s) => s.triangles))
  )
    return;
  const supports = transformByFrame(edit.removed(donor.body), sourceToFit),
    tool = transformByFrame(donor.tool, sourceToFit);
  const body = join(carrier, arm, supports, tool);
  if (!body) return;
  return {
    body,
    supports,
    tool,
    sourceToFit,
    supportShells,
    swordPod: arm.witness,
    carrierCuff: arm.cuff.id,
    donorCuff: largest(parts.forearm).id,
    recess: 0,
  };
}

export function replaceSwordPod(
  body: Body,
  pod: ISwordPodWitness,
  supports: Body,
  tool: Body,
): Body | undefined {
  const arm = podOn(body, false);
  if (!arm || !isDeepStrictEqual(arm.witness, pod)) return;
  if (!(armClearance(body, supports, tool) > 0)) return;
  return join(body, arm, supports, tool);
}

export function swordForearmPlan(
  held: IHeldTool,
  geometry: IGalleryGeometry,
  cuts: readonly ISectionCut[],
): ReturnType<typeof galleryCutPlan> | undefined {
  const { body, tool, grip } = held;
  const mesh = stripMesh(body, G.Upper),
    parts = raisedSwordArm(mesh, body);
  if (
    !parts ||
    held.owner !== S.LEFT_HAND ||
    !geometry.sections.includes(held.owner) ||
    !inToolHand(mesh, parts, tool, grip)
  )
    return;
  const arm = raisedSwordCuts(body, mesh, parts, cuts);
  if (arm)
    return heldArmPlan(
      body,
      geometry,
      arm,
      { seed: [...cuts], refined: [...cuts] },
      S.LEFT_TORSO,
    );
}
