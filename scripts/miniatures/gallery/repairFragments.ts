/**
 * Reassign a hand or a flank detail that the conversion left in the leg
 * group. A candidate must preserve every original face and be supported
 * exclusively by the measured upper body. The caller still verifies all cuts,
 * mounts and detail levels on the proposed body.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  legChainsForConfiguration,
  sectionTreeForConfiguration,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { crosses } from '../mounts/checks';
import { fitWingCockpit } from './cutsWingCockpit';
import { repairHeldWeapon } from './heldWeapon';
import { moveShells } from './moveShells';
import { repairFoldedHand } from './repairFoldedHand';
import { repairReachingHand } from './repairReachingHand';
import { repairWaist } from './repairWaist';
import { repairWing } from './repairWing';
import { stripMesh, type IStripMesh } from './stripMesh';
import { attached, fragmentTree, supportedFragments } from './verifyFragments';

export interface IFragmentRepair {
  readonly surfaces: readonly IMiniatureSurface[];
  readonly cuts: readonly ISectionCut[];
  /** Additional armor cuts applied after projecting sockets on the intact body. */
  readonly damageCuts?: readonly ISectionCut[];
  readonly warnings?: readonly string[];
  readonly repairs: readonly ({
    readonly shells: readonly number[];
    readonly triangles: number;
  } & (
    | { readonly section: S; readonly kind?: 'inverted-arm' | 'inverted-leg' }
    | {
        /** Upper face ordinals after the arm and hip transfers. Each listed
         * split duplicates a source vertex at the end of its paint surface. */
        readonly kind: 'yoke-winding';
        readonly section: S.CENTER_TORSO;
        readonly faces: readonly number[];
        readonly splits: readonly {
          readonly surface: number;
          readonly vertices: readonly number[];
        }[];
        readonly openEdges: number;
        readonly nonManifoldEdges: number;
        readonly beforeHash: string;
        readonly afterHash: string;
      }
    | {
        readonly kind: 'base-cap';
        readonly contact: 'welded-plume';
        readonly section?: never;
      }
  ))[];
}

export function touches(
  box: Box3,
  mesh: Pick<IMiniatureSurface, 'positions' | 'indices'>,
  triangles?: readonly number[],
): boolean {
  const { positions, indices } = mesh;
  const triangle = new Triangle();
  const total = triangles?.length ?? indices.length / 3;
  for (let t = 0; t < total; t++) {
    const i = 3 * (triangles ? triangles[t] : t);
    triangle.a.fromArray(positions, 3 * indices[i]);
    triangle.b.fromArray(positions, 3 * indices[i + 1]);
    triangle.c.fromArray(positions, 3 * indices[i + 2]);
    if (box.intersectsTriangle(triangle)) return true;
  }
  return false;
}

/** Overlapping bounds alone cannot justify moving a second shell. Every
 * shell must contact the arm directly or through another piece of the hand. */
function connectedHand(
  original: readonly IMiniatureSurface[],
  body: readonly IMiniatureSurface[],
) {
  const lower = stripMesh(original, G.Lower);
  const parts = lower.shells.map((shell) => fragmentTree(lower, [shell]));
  const joined = new Set(parts.filter((part) => attached(part, G.Upper, body)));
  for (const contact of joined)
    for (const part of parts)
      if (!joined.has(part) && crosses(contact, part)) joined.add(part);
  return joined.size === parts.length;
}

function reach({
  plane: {
    normal: [x, y, z],
  },
}: ISectionCut) {
  if (x === 0 && y === 1 && z === 0) return 'front';
  if (x === 0 && y === 0 && z === -1) return 'down';
  return undefined;
}

/** Extend only the inner edge of a reaching hand, or the bottom of a
 * hanging one. Never reach across the torso or cut a new component. */
function extend(
  cut: ISectionCut,
  left: boolean,
  hand: Box3,
  upper: IStripMesh,
  withoutArm: readonly IMiniatureSurface[],
): ISectionCut | undefined {
  const { bounds, plane } = cut;
  const down = reach(cut) === 'down';
  if (cut.mode !== Mode.CLIP_AND_CAP || !cut.clipBounds || !bounds) return;
  const before = new Box3(new Vector3(...bounds.lo), new Vector3(...bounds.hi));
  if (down) before.max.z = Math.min(before.max.z, plane.point[2]);
  else before.min.y = Math.max(before.min.y, plane.point[1]);
  if (!before.intersectsBox(hand)) return;
  const after = before.clone();
  if (down) after.min.z = Math.min(after.min.z, hand.min.z);
  else if (left) after.max.x = Math.max(after.max.x, hand.max.x);
  else after.min.x = Math.min(after.min.x, hand.min.x);
  if (!after.containsBox(hand)) return;
  if (after.equals(before)) return cut;
  const extra = after.clone();
  if (down) extra.max.z = before.min.z;
  else if (left) extra.min.x = before.max.x;
  else extra.max.x = before.min.x;
  if (withoutArm.some((s) => s.group === G.Upper && touches(extra, s))) return;
  for (const shell of upper.shells) {
    if (
      touches(extra, upper, shell.triangles) &&
      !touches(before, upper, shell.triangles)
    )
      return;
  }
  return {
    ...cut,
    bounds: {
      lo: [after.min.x, bounds.lo[1], after.min.z],
      hi: [after.max.x, bounds.hi[1], bounds.hi[2]],
    },
  };
}

/** Multiple details are eligible only at exact matching waist seams.
 * Otherwise a single connected hand must account for the whole transfer. */
export function repairFragments(
  surfaces: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  configuration: MechConfiguration,
): IFragmentRepair | undefined {
  const loose = supportedFragments(surfaces).filter((f) => f.group === G.Lower);
  const one = (id: S) => {
    const matches = cuts.filter((c) => c.section === id);
    return matches.length === 1 && matches[0].group === G.Upper
      ? matches[0]
      : undefined;
  };
  if (!loose.length)
    return repairWaist(surfaces, cuts, configuration, loose, one);
  const wing = repairWing(surfaces, cuts, configuration, loose);
  if (wing) return fitWingCockpit(wing, touches);
  const { tree, shells } = loose[0];
  const { box } = tree;
  const left = box.max.x < 0;
  if (!left && box.min.x <= 0) return;
  const handId = left ? S.LEFT_HAND : S.RIGHT_HAND;
  if (!sectionTreeForConfiguration(configuration).some((s) => s.id === handId))
    return;
  const hand = one(handId);
  const wrist = one(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM);
  const arm = one(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
  const torso = one(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
  if (arm?.mode === Mode.CLIP_AND_CAP || (!hand && !wrist)) {
    const joined = repairWaist(surfaces, cuts, configuration, loose, one);
    if (joined || !hand || !wrist) return joined;
    if (arm && torso) {
      const grip = repairHeldWeapon(
        surfaces,
        cuts,
        configuration,
        loose,
        torso,
        arm,
        wrist,
        hand,
      );
      if (grip) return grip;
    }
  }
  if (
    !hand ||
    !wrist ||
    !arm ||
    !torso ||
    !reach(hand) ||
    reach(hand) !== reach(wrist) ||
    (reach(hand) === 'down'
      ? hand.plane.point[2] >= wrist.plane.point[2]
      : hand.plane.point[1] <= wrist.plane.point[1]) ||
    torso.mode !== Mode.CLIP_AND_CAP
  )
    return;
  const sign = left ? -1 : 1;
  // A measured whole-arm selector can lean forward around the wrist.
  // Only the exact, unchanged whole-shell transfer below may use it.
  const angled =
    loose.length > 1 &&
    hand.mode === Mode.REMOVE_SHELLS &&
    sign * arm.plane.normal[0] > 0 &&
    arm.plane.normal[1] > 0;
  if (
    sign * torso.plane.point[0] <= 0 ||
    sign * (arm.plane.point[0] - torso.plane.point[0]) <= 0 ||
    [torso, arm].some(
      (c) =>
        (c.bounds && (c.mode !== Mode.CLIP_AND_CAP || !c.clipBounds)) ||
        (!(c === arm && angled) &&
          (c.plane.normal[0] !== sign || c.plane.normal[1] !== 0)) ||
        c.plane.normal[2] !== 0,
    )
  )
    return;
  for (const { tree: part } of loose) {
    const inner = left ? part.box.max.x : part.box.min.x;
    if (sign * (inner - torso.plane.point[0]) <= 0) return;
  }
  const folded = repairFoldedHand(
    surfaces,
    cuts,
    configuration,
    loose,
    torso,
    arm,
    wrist,
    hand,
  );
  if (folded || loose.length !== 1) return folded;
  const reaching = repairReachingHand(
    surfaces,
    cuts,
    configuration,
    loose[0],
    torso,
    arm,
    wrist,
    hand,
  );
  if (reaching || arm.mode !== Mode.REMOVE_SHELLS) return reaching;
  const withoutArm = segmentBodySurfaces(
    surfaces,
    [arm.section],
    [arm],
  ).surfaces;
  if (
    !withoutArm.some((s) => s.group === G.Upper && s.indices.length) ||
    attached(tree, G.Upper, withoutArm)
  )
    return;
  const upper = stripMesh(surfaces, G.Upper);
  const forearmCut = extend(wrist, left, box, upper, withoutArm);
  const handCut = extend(hand, left, box, upper, withoutArm);
  if (!forearmCut || !handCut) return;

  const transfer = moveShells(surfaces, G.Lower, shells);
  if (!transfer || !connectedHand(transfer.original, surfaces)) return;
  // A bounded torso cut can stop above the fingertips. In that case
  // the unbounded parent arm selector must already take all of them.
  if (
    torso.bounds &&
    segmentBodySurfaces(transfer.moved, [arm.section], [arm]).surfaces.length
  )
    return;
  const feet = legChainsForConfiguration(configuration).map((l) => l.foot);
  if (segmentBodySurfaces(transfer.original, feet, cuts).removedTriangles)
    return;
  return {
    surfaces: transfer.surfaces,
    cuts: cuts.map((c) =>
      c === hand ? handCut : c === wrist ? forearmCut : c,
    ),
    repairs: [{ section: handId, shells, triangles: transfer.triangles }],
  };
}
