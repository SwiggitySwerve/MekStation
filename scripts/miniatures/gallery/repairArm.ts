/**
 * A converted arm can straddle the waist, leaving the palm in the leg
 * group. Rejoin only measured rims and prove the two distal selections.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
  type ISectionCutBounds,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as Config } from '@/types/unit/BattleMechInterfaces';

import type { IFragmentRepair } from './repairFragments';

import { crosses } from '../mounts/checks';
import { selectsExactly } from './cutsShell';
import { moveShells } from './moveShells';
import { stripMesh, type IStripMesh } from './stripMesh';
import { attached, fragmentTree } from './verifyFragments';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

export function envelope(parts: readonly Shell[]): ISectionCutBounds {
  const min = (axis: number) => Math.min(...parts.map((s) => s.lo[axis]));
  const max = (axis: number) => Math.max(...parts.map((s) => s.hi[axis]));
  return { lo: [min(0), min(1), min(2)], hi: [max(0), max(1), max(2)] };
}

/** Follow actual triangle contacts, starting at a known part of a limb. */
export function touchingShells(
  mesh: IStripMesh,
  parts: readonly Shell[],
  start: Shell,
): ReadonlySet<Shell> {
  if (!parts.includes(start)) return new Set();
  const trees = new Map(parts.map((s) => [s, fragmentTree(mesh, [s])]));
  const reached = new Set([start]);
  for (const a of reached)
    for (const [b, tree] of trees)
      if (!reached.has(b) && crosses(trees.get(a)!, tree)) reached.add(b);
  return reached;
}

function connected(mesh: IStripMesh, parts: readonly Shell[]) {
  if (parts.length <= 1) return parts.length === 1;
  return touchingShells(mesh, parts, parts[0]).size === parts.length;
}

/** Shells carrying appended faces, including any newly joined palm. */
export function movedShells(mesh: IStripMesh, triangles: number): Shell[] {
  const { shellByTriangle } = mesh;
  const ids = new Set(
    shellByTriangle.subarray(shellByTriangle.length - triangles),
  );
  return Array.from(ids, (id) => mesh.shells[id]);
}

/** Both segments must be connected, with a continuous chain of contacts
 * from the hand through the forearm to the remaining upper body. */
export function supportedHand(
  mesh: IStripMesh,
  fist: readonly Shell[],
  links: readonly Shell[],
  body: Body,
  triangles: number,
): boolean {
  if (!movedShells(mesh, triangles).every((s) => fist.includes(s)))
    return false;
  if (!connected(mesh, fist) || !connected(mesh, links)) return false;
  const other = mesh.shells.filter(
    (s) => !fist.includes(s) && !links.includes(s),
  );
  if (!other.length) return false;
  const hand = fragmentTree(mesh, fist);
  const forearm = fragmentTree(mesh, links);
  const rest = fragmentTree(mesh, other);
  return (
    crosses(hand, forearm) &&
    crosses(forearm, rest) &&
    !crosses(hand, rest) &&
    !attached(hand, G.Lower, body) &&
    !attached(forearm, G.Lower, body)
  );
}

function transferSide(
  body: Body,
  cuts: readonly ISectionCut[],
  lower: IStripMesh,
  waist: number,
  left: boolean,
): IFragmentRepair | undefined {
  const one = (id: S) => {
    const matches = cuts.filter((c) => c.section === id);
    return matches.length === 1 && matches[0].group === G.Upper
      ? matches[0]
      : undefined;
  };
  const torso = one(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
  const arm = one(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
  const forearm = one(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM);
  const hand = one(left ? S.LEFT_HAND : S.RIGHT_HAND);
  const sign = left ? -1 : 1;
  if (
    !arm ||
    !torso ||
    !forearm ||
    !hand ||
    !hand.bounds ||
    !forearm.bounds ||
    !hand.clipBounds ||
    !forearm.clipBounds ||
    arm.bounds ||
    arm.plane.normal[0] !== sign ||
    torso.plane.normal[0] !== sign ||
    torso.mode !== Mode.CLIP_AND_CAP
  )
    return;
  const wall = sign * torso.plane.point[0];
  const shoulder = sign * arm.plane.point[0];
  const down = hand.plane.normal[2] === -1;
  const axis = down ? 2 : 1;
  const direction = down ? -1 : 1;
  if (
    wall <= 0 ||
    shoulder <= wall ||
    [hand, forearm].some(
      (c) => c.mode !== Mode.CLIP_AND_CAP || c.plane.normal[axis] !== direction,
    )
  )
    return;
  const elbow = direction * forearm.plane.point[axis],
    wrist = direction * hand.plane.point[axis];
  if (wrist <= elbow) return;
  const outside = (s: Shell) => (left ? -s.hi[0] > wall : s.lo[0] > wall);
  const base = (s: Shell) => (down ? -s.hi[2] : s.lo[1]);
  const tip = (s: Shell) => (down ? -s.lo[2] : s.hi[1]);
  const distal = (s: Shell) => outside(s) && base(s) > elbow && tip(s) > wrist;
  const candidates = lower.shells.filter((s) => s.hi[2] === waist && distal(s));
  if (!candidates.length) return;
  const shells = candidates.map((s) => s.id);
  const transfer = moveShells(body, G.Lower, shells, 'arm-rim');
  if (!transfer) return;
  const { surfaces, original, moved, triangles } = transfer;
  const part = fragmentTree(lower, candidates);
  const upperAfterArm = (src: Body) =>
    segmentBodySurfaces(src, [arm.section], [arm]).surfaces.filter(
      (s) => s.group === G.Upper,
    );
  const prior = upperAfterArm(body);
  if (
    !prior.length ||
    attached(part, G.Upper, prior) ||
    surfaceDigest(prior) !== surfaceDigest(upperAfterArm(surfaces))
  )
    return;
  // No other section is allowed to claim the transferred vertices.
  for (const cut of cuts) {
    if ([arm, torso, forearm, hand].includes(cut)) continue;
    const sample = cut.group === G.Lower ? original : moved;
    if (segmentBodySurfaces(sample, [cut.section], [cut]).removedTriangles)
      return;
  }
  const mesh = stripMesh(surfaces, G.Upper);
  const fist = mesh.shells.filter(distal);
  const links = mesh.shells.filter(
    (s) => outside(s) && !fist.includes(s) && (base(s) + tip(s)) / 2 > elbow,
  );
  if (!supportedHand(mesh, fist, links, surfaces, triangles)) return;

  const mode = Mode.REMOVE_SHELLS;
  const reach = [...links, ...fist];
  const elbowCut: ISectionCut = {
    section: forearm.section,
    group: G.Upper,
    mode,
    plane: forearm.plane,
    bounds: envelope(reach),
  };
  // A palm may wrap back around the cuff. Select at the midpoint
  // between the calibrated wrist and the palm's measured inner edge.
  const point: [number, number, number] = [...hand.plane.point];
  point[axis] = (direction * (wrist + Math.min(...fist.map(base)))) / 2;
  const wristCut: ISectionCut = {
    section: hand.section,
    group: G.Upper,
    mode,
    bounds: envelope(fist),
    plane: { point, normal: hand.plane.normal },
  };
  const check = createSectionGeometryCheck(surfaces);
  if (
    !selectsExactly(surfaces, mesh, elbowCut, reach) ||
    !selectsExactly(surfaces, mesh, wristCut, fist) ||
    [elbowCut, wristCut, arm, torso].some((c) => check(c).length)
  )
    return;
  return {
    surfaces,
    cuts: cuts.map((c) =>
      c === hand ? wristCut : c === forearm ? elbowCut : c,
    ),
    repairs: [{ section: hand.section, shells, triangles }],
  };
}

export function repairArm(
  surfaces: Body,
  cuts: readonly ISectionCut[],
  configuration: Config,
): IFragmentRepair | undefined {
  if (configuration !== Config.BIPED) return;
  const waist = groupBounds(surfaces, G.Lower).hi[2];
  const lower = stripMesh(surfaces, G.Lower);
  const left = transferSide(surfaces, cuts, lower, waist, true);
  const right = transferSide(surfaces, cuts, lower, waist, false);
  // Transfers change shell ordinals. Do not combine independent edits.
  if (!left || !right) return left ?? right;
}
