/**
 * On a carrier with one large weapon pod, the donor's entire left arm
 * attaches at the shoulder. Register the two prints using paired torso
 * tabs, preserving the original carrier for every other loadout.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Vector3 } from 'three';

import {
  transformByFrame,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  IDENTITY_FRAME,
  applyFrame,
  composeFrames,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';
import type { IRetractedPlacement } from './retractedBracket';
import type { IShoulderDatum } from './shoulderRegistration';

import { crosses, meshTree } from '../mounts/checks';
import { armClearance, joinReplacementArm } from './replacementArm';
import { bladeSupports } from './retractableBlade';
import { armParts } from './retractableBladeCuts';
import {
  registerShoulders,
  shoulderDatum,
  shellMidpoint,
} from './shoulderRegistration';
import { StripEdits, stripMesh, type IStripMesh } from './stripMesh';
import {
  shellTree,
  shellWitness,
  span,
  witnessedShell,
} from './stripShellGeometry';

type Body = IHeldTool['body'];
type Shell = IStripMesh['shells'][number];
type Witness = ReturnType<typeof shellWitness>;

export interface IShoulderPodWitness {
  readonly core: Witness;
  readonly root: Witness;
  readonly tabs: readonly Witness[];
  readonly removed: readonly Witness[];
}

interface IShoulderRail extends Omit<IRetractedPlacement, 'supportShells'> {
  readonly body: Body;
  readonly shoulderPod: IShoulderPodWitness;
  readonly supportShells: readonly number[];
}

function podBranch({ mesh, links, core, neighbors, tabs }: IShoulderDatum) {
  const roots = neighbors.filter(
    (s) =>
      s.lo[0] < core.lo[0] &&
      s.hi[0] < 0 &&
      span(s, 1) > span(s, 2) &&
      span(s, 1) > span(s, 0),
  );
  if (roots.length !== 1) return;
  const [root] = roots;
  const parts = new Set([root]);
  for (const s of parts) {
    if (s.hi[0] >= 0 || (s !== root && neighbors.includes(s))) return;
    for (const i of links.neighbors(s.id))
      if (i !== core.id) parts.add(mesh.shells[i]);
  }
  const pod: IShoulderPodWitness = {
    core: shellWitness(core),
    root: shellWitness(root),
    tabs: tabs.map(shellWitness),
    removed: [...parts].map(shellWitness),
  };
  return { pod, root };
}

/** The point-welded Deva rail shares a source shell with its blade. Account
 * for that shell once, then take only the retained rail from the split. */
function donorArm(donor: IHeldTool, raw: Body, source: IShoulderDatum) {
  const { mesh, links } = source;
  const blade = stripMesh(donor.tool, G.Upper).shells;
  if (blade.length !== 1) return;
  const tree = meshTree(donor.tool);
  const contacts = mesh.shells.filter((s) =>
    crosses(tree, shellTree(mesh, s.id)),
  );
  const seat = bladeSupports(contacts, blade[0], links);
  if (!seat || seat.sliding) return;
  const groups = armParts(mesh, seat.rail, links);
  if (!groups) return;
  const parts = groups.flat(),
    ball = groups[3][0],
    cuff = groups[1][0];
  const original = stripMesh(raw, G.Upper);
  const supportShells: number[] = [];
  for (const s of parts) {
    const matched = witnessedShell(original, shellWitness(s));
    if (matched) supportShells.push(matched.id);
    else if (
      s === seat.rail &&
      original.shells[donor.shell]?.triangles.length ===
        s.triangles.length + blade[0].triangles.length
    )
      supportShells.push(donor.shell);
    else return;
  }
  const edit = new StripEdits(mesh);
  if (
    new Set(supportShells).size !== parts.length ||
    !edit.remove(parts.flatMap((s) => s.triangles))
  )
    return;
  return { ball, cuff, supportShells, part: edit.removed(donor.body) };
}

/** A previously stripped barrel can leave an isolated collar. Remove all
 * surviving witnesses of the original branch, including that collar. */
function removePod(
  body: Body,
  target: IShoulderDatum,
  pod: IShoulderPodWitness,
) {
  const { mesh, core, links, tabs } = target;
  if (
    !isDeepStrictEqual(shellWitness(core), pod.core) ||
    !isDeepStrictEqual(tabs.map(shellWitness), pod.tabs)
  )
    return;
  const parts = new Set(
    pod.removed
      .map((w) => witnessedShell(mesh, w))
      .filter((s): s is Shell => !!s),
  );
  const root = witnessedShell(mesh, pod.root);
  if (!root || !parts.has(root) || !links.neighbors(core.id).includes(root.id))
    return;
  for (const s of parts)
    if (
      links
        .neighbors(s.id)
        .some((i) => i !== core.id && !parts.has(mesh.shells[i]))
    )
      return;
  const edit = new StripEdits(mesh);
  if (!edit.remove([...parts].flatMap((s) => s.triangles))) return;
  return edit.apply(body);
}

function join(
  rest: Body,
  pod: IShoulderPodWitness,
  supports: Body,
  tool: Body,
) {
  const body = joinReplacementArm(rest, pod.core, supports, tool);
  if (body && armClearance(rest, supports, tool) > 0) return body;
}

export function replaceShoulderPod(
  body: Body,
  pod: IShoulderPodWitness,
  supports: Body,
  tool: Body,
): Body | undefined {
  const target = shoulderDatum(stripMesh(body, G.Upper));
  const rest = target && removePod(body, target, pod);
  return rest && join(rest, pod, supports, tool);
}

/** Keep the shoulder ball fixed. The Malak's hand grazes its leg in the
 * original stance. Open the arm in whole degrees, up to the observed
 * three-degree correction, and require the full assembly to clear. */
function opening(pose: IFrame, ball: Shell, degrees: number) {
  if (!degrees) return pose;
  const pivot = applyFrame(pose, shellMidpoint(ball).toArray());
  const angle = (degrees * Math.PI) / 180;
  const rotation: IFrame = {
    ...IDENTITY_FRAME,
    up: [Math.sin(angle), 0, Math.cos(angle)],
  };
  const origin = new Vector3(...pivot)
    .sub(new Vector3(...applyFrame(rotation, pivot)))
    .toArray();
  return composeFrames({ ...rotation, origin }, pose);
}

export function fitShoulderRail(
  carrier: Body,
  raw: Body,
  level: MountLevel,
  donor: IHeldTool,
): IShoulderRail | undefined {
  const source = shoulderDatum(stripMesh(donor.body, G.Upper)),
    target = shoulderDatum(stripMesh(carrier, G.Upper));
  if (!source || !target) return;
  const pose = registerShoulders(source, target, level),
    mount = podBranch(target);
  if (!pose || !mount) return;
  const arm = donorArm(donor, raw, source),
    rest = removePod(carrier, target, mount.pod);
  if (!arm || !rest) return;
  for (let degrees = 0; degrees <= 3; degrees++) {
    const sourceToFit = opening(pose, arm.ball, degrees);
    const supports = transformByFrame(arm.part, sourceToFit),
      tool = transformByFrame(donor.tool, sourceToFit);
    const body = join(rest, mount.pod, supports, tool);
    if (body)
      return {
        body,
        tool,
        supports,
        sourceToFit,
        shoulderPod: mount.pod,
        supportShells: arm.supportShells,
        carrierCuff: mount.root.id,
        donorCuff: arm.cuff.id,
        recess: 0,
      };
  }
}
