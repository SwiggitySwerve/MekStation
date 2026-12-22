/**
 * The sliding blade, its rail and the hand belong to one printed forearm.
 * A laser pod in its place has no wrist. Register the complete artist
 * assembly at the shared upper arm and shoulder ball, keeping the torso.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';

import {
  transformByFrame,
  type MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IHeldTool } from './heldTool';
import type { IRetractedPlacement } from './retractedBracket';

import { registerCuff } from './cuffRegistration';
import { armClearance, joinReplacementArm } from './replacementArm';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { shellWitness, span, witnessedShell } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Body = IHeldTool['body'];
type Shell = IStripMesh['shells'][number];
type Witness = ReturnType<typeof shellWitness>;

export interface IPodWitness {
  readonly upper: Witness;
  readonly shoulder: Witness;
  readonly removed: readonly Witness[];
}

interface ISlidingPlacement extends Omit<IRetractedPlacement, 'supportShells'> {
  readonly body: Body;
  readonly pod: IPodWitness;
  readonly supportShells: readonly number[];
}

/** The shoulder ball and upright casting both touch the core. There
 * must be just one path out to the elbow and no second torso contact. */
function hangingArm(body: Body) {
  const mesh = stripMesh(body, G.Upper),
    links = new ShellContacts(mesh);
  const near = (s: Shell) => links.neighbors(s.id).map((i) => mesh.shells[i]);
  const core = mesh.shells
    .filter((s) => s.lo[0] < 0 && s.hi[0] > 0)
    .sort((a, b) => span(b, 0) - span(a, 0))[0];
  if (!core) return;
  const neighbors = near(core);
  const matches = neighbors.flatMap((upper) => {
    if (
      upper.hi[0] >= 0 ||
      upper.lo[0] >= core.lo[0] ||
      span(upper, 2) <= span(upper, 0)
    )
      return [];
    const joints = near(upper).filter((s) => s !== core);
    const shoulder = joints.find((s) => neighbors.includes(s)),
      elbow = joints.find((s) => !neighbors.includes(s));
    if (
      joints.length !== 2 ||
      !shoulder ||
      !elbow ||
      shoulder.lo[2] <= elbow.hi[2] ||
      near(elbow).length !== 2
    )
      return [];
    const cuff = near(elbow).find((s) => s !== upper);
    if (!cuff || span(cuff, 1) < span(elbow, 1) * 2) return [];
    const parts = new Set([elbow]);
    for (const s of parts) {
      if (
        s.hi[0] >= 0 ||
        neighbors.includes(s) ||
        s.triangles.some((t) => mesh.protectedFaces.has(t))
      )
        return [];
      for (const n of near(s)) if (n !== upper) parts.add(n);
    }
    return [{ mesh, upper, shoulder, elbow, cuff, parts: [...parts] }];
  });
  if (matches.length === 1) return matches[0];
}
type Arm = NonNullable<ReturnType<typeof hangingArm>>;

function removeArm(body: Body, arm: Arm) {
  const edit = new StripEdits(arm.mesh);
  if (edit.remove(arm.parts.flatMap((s) => s.triangles)))
    return { rest: edit.apply(body), part: edit.removed(body) };
}

/** Re-identify the same pod after the two individual laser barrels have
 * been stripped. The thigh correction can change the shell numbers. */
function witness(arm: Arm, parts: readonly Shell[]): IPodWitness {
  return {
    upper: shellWitness(arm.upper),
    shoulder: shellWitness(arm.shoulder),
    removed: parts.map(shellWitness),
  };
}

function join(body: Body, arm: Arm, supports: Body, tool: Body) {
  const stripped = removeArm(body, arm);
  if (!stripped) return;
  return joinReplacementArm(
    stripped.rest,
    shellWitness(arm.upper),
    supports,
    tool,
  );
}

export function replaceBarePod(
  body: Body,
  pod: IPodWitness,
  supports: Body,
  tool: Body,
): Body | undefined {
  const arm = hangingArm(body);
  if (!arm || !isDeepStrictEqual(witness(arm, arm.parts), pod)) return;
  if (!(armClearance(body, supports, tool) > 0)) return;
  return join(body, arm, supports, tool);
}

export function fitSlidingForearm(
  carrier: Body,
  raw: Body,
  level: MountLevel,
  donor: IHeldTool,
): ISlidingPlacement | undefined {
  const source = hangingArm(donor.body),
    target = hangingArm(carrier);
  if (!source || !target || target.parts.length !== 5) return;
  const { elbow, cuff } = target;
  const [plate, ...barrels] = target.parts
    .filter((s) => s !== elbow && s !== cuff)
    .sort((a, b) => span(b, 0) - span(a, 0));
  if (
    barrels.some(
      (s) => s.hi[1] <= plate.hi[1] || span(s, 0) >= span(plate, 0) / 2,
    )
  )
    return;
  const surface = (a: Arm) => ({
    mesh: a.mesh,
    cuff: a.upper,
    plate: a.shoulder,
  });
  const sourceToFit = registerCuff(
    surface(source),
    surface(target),
    level,
    'upper-arm',
  );
  if (!sourceToFit) return;
  const original = stripMesh(raw, G.Upper);
  const supportShells = source.parts.map(
    (s) => witnessedShell(original, shellWitness(s))?.id,
  );
  if (
    !supportShells.every(
      (n): n is number => n !== undefined && n !== donor.shell,
    ) ||
    new Set(supportShells).size !== source.parts.length
  )
    return;
  const removed = removeArm(donor.body, source);
  if (!removed) return;
  const supports = transformByFrame(removed.part, sourceToFit);
  const tool = transformByFrame(donor.tool, sourceToFit);
  const body = join(carrier, target, supports, tool);
  if (!body) return;
  return {
    body,
    supports,
    tool,
    sourceToFit,
    supportShells,
    carrierCuff: cuff.id,
    donorCuff: source.cuff.id,
    recess: 0,
    pod: witness(target, [elbow, cuff, plate]),
  };
}
