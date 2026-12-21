/**
 * Keep measured wrist weapons on their own damage section.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  HardpointFacing,
  SectionCutMode as Mode,
  type ISeatHardpoint,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IRemoval } from './types';

import { matchesBarrel } from './barrels';
import { registerDroppedForearm } from './cutsDroppedForearm';
import { registerInsertWrist } from './forearmInserts';
import { supportedHand } from './repairArm';
import { touches } from './repairFragments';
import { seatContact } from './seats';
import { backs, frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';
import { createSectionGeometryCheck } from './verifySections';

type Body = readonly IMiniatureSurface[];
type Cuts = readonly ISectionCut[];

/** A wrist can avoid an open seam by moving forward through the palm.
 * A pair of individually corroborated shafts on one exposed plate can
 * recover the back edge of that palm without copying a studio cut. */
function registerSide(
  body: Body,
  cuts: Cuts,
  paired: readonly IRemoval[],
  reference: readonly ISeatHardpoint[],
  left: boolean,
): Cuts {
  const location = left ? L.LEFT_ARM : L.RIGHT_ARM;
  const roots = paired.filter((r) => r.location === location);
  const seats = reference.filter((s) => s.location === location);
  if (roots.length !== 2 || seats.length !== 2) return cuts;
  const one = (id: S) => {
    const rows = cuts.filter((c) => c.section === id);
    if (rows.length === 1 && rows[0].group === G.Upper) return rows[0];
  };
  const hand = one(left ? S.LEFT_HAND : S.RIGHT_HAND),
    forearm = one(left ? S.LEFT_FOREARM : S.RIGHT_FOREARM);
  const arm = one(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM),
    torso = one(left ? S.LEFT_TORSO : S.RIGHT_TORSO);
  if (
    !hand?.bounds ||
    !forearm ||
    !arm ||
    !torso ||
    [hand, forearm].some(
      (c) =>
        !c.clipBounds ||
        !c.bounds ||
        c.mode !== Mode.CLIP_AND_CAP ||
        c.plane.normal[1] !== 1,
    ) ||
    arm.mode !== Mode.REMOVE_SHELLS ||
    arm.plane.normal[0] !== (left ? -1 : 1)
  )
    return cuts;
  const { lo, hi } = hand.bounds;
  const wrist = hand.plane.point[1],
    elbow = forearm.plane.point[1];
  const plugs = new Set<ISeatHardpoint>();
  let diameter = Infinity;
  for (const root of roots) {
    const { axis } = root;
    if (
      root.rear ||
      root.kind !== 'shell' ||
      !axis ||
      root.openings ||
      axis.frame.forward[1] <= 0
    )
      return cuts;
    const matching = seats.filter(
      (s) =>
        s.group === G.Upper &&
        s.section === hand.section &&
        s.facing === HardpointFacing.FRONT &&
        matchesBarrel(s, axis),
    );
    if (matching.length !== 1) return cuts;
    const [seat] = matching;
    const [x, y, z] = seatContact(seat);
    const size = Math.min(axis.width, axis.height);
    if (
      !(y > elbow && y <= wrist && wrist - y <= size / 4) ||
      x - axis.width / 2 < lo[0] ||
      x + axis.width / 2 > hi[0] ||
      z - axis.height / 2 < lo[2] ||
      z + axis.height / 2 > hi[2]
    )
      return cuts;
    diameter = Math.min(diameter, size);
    plugs.add(seat);
  }
  if (plugs.size !== 2) return cuts;
  const mesh = stripMesh(body, G.Upper);
  const support = mesh.shells.find((s) =>
    roots.every((r) => backs(mesh, s, r)),
  );
  if (
    !support ||
    support.lo[1] >= elbow ||
    support.hi[1] > wrist ||
    support.triangles.some((t) => mesh.protectedFaces.has(t))
  )
    return cuts;
  for (const seat of plugs) {
    const [x, y, z] = seatContact(seat);
    const hit = frontFace(mesh, undefined, x, z, 1);
    if (hit.shell !== support.id || Math.abs(hit.depth - y) > diameter / 100)
      return cuts;
  }
  // Require the old slice to intersect a single palm, with separate
  // fingers joined only through it. The extra slice may enter its carrier
  // but must not touch another plate, the cockpit or the parent shoulder.
  const box = new Box3(new Vector3(...lo), new Vector3(...hi));
  box.min.y = wrist;
  const fist = mesh.shells.filter((s) => touches(box, mesh, s.triangles));
  const palm = fist.filter((s) => s.lo[1] < wrist);
  if (fist.length < 2 || palm.length !== 1) return cuts;
  // Start just behind the palm. Vertex welding can still open a seam on
  // one slice, so retry in small steps up to a sixteenth of a bore radius.
  const [x, , z] = hand.plane.point;
  const check = createSectionGeometryCheck(body);
  const candidate = [1 / 256, 1 / 128, 1 / 64, 1 / 32]
    .map(
      (step): ISectionCut => ({
        ...hand,
        plane: {
          ...hand.plane,
          point: [x, palm[0].lo[1] - diameter * step, z],
        },
      }),
    )
    .find((c) => !check(c).length);
  if (!candidate) return cuts;
  const y = candidate.plane.point[1];
  if (
    wrist - y > Math.min(diameter, (wrist - elbow) / 4) ||
    seats.some((s) => s.anchor.rest.origin[1] <= y)
  )
    return cuts;
  box.min.y = y;
  if (
    fist.some(
      (s) =>
        !box.containsPoint(new Vector3(...s.lo)) ||
        !box.containsPoint(new Vector3(...s.hi)) ||
        s.triangles.some((t) => mesh.protectedFaces.has(t)),
    ) ||
    mesh.shells.some(
      (s) =>
        s !== support && !fist.includes(s) && touches(box, mesh, s.triangles),
    ) ||
    !supportedHand(mesh, fist, [support], body, 0)
  )
    return cuts;

  const next = cuts.map((c) => (c === hand ? candidate : c));
  const after = stripMesh(
    segmentBodySurfaces(body, [hand.section], next).surfaces,
    G.Upper,
  );
  if (after.shells.length !== mesh.shells.length - fist.length) return cuts;
  const links = new ShellContacts(after);
  for (const seat of plugs) {
    const [u, , v] = seatContact(seat);
    const hit = frontFace(after, undefined, u, v, 1);
    if (
      hit.shell === undefined ||
      Math.abs(hit.depth - y) > diameter / 100 ||
      !links.neighbors(hit.shell).length
    )
      return cuts;
  }
  // Moving a child plane must leave the entire parent cascade identical,
  // including its caps, across each independent destruction boundary.
  for (const parent of [forearm, arm, torso]) {
    const omitted = sectionSubtree(parent.section, C.BIPED);
    const damage = (planes: Cuts) =>
      surfaceDigest(segmentBodySurfaces(body, omitted, planes).surfaces);
    if (damage(next) !== damage(cuts)) return cuts;
  }
  return next;
}

export function registerHandCollars(
  body: Body,
  cuts: Cuts,
  paired: readonly IRemoval[],
  configuration: C,
  reference: readonly ISeatHardpoint[] = [],
): Cuts {
  if (configuration !== C.BIPED) return cuts;
  const sleeveCuts = registerInsertWrist(body, cuts, paired);
  if (sleeveCuts || !reference.length) return sleeveCuts ?? cuts;
  const hanging = registerDroppedForearm(body, cuts, paired, reference);
  const first = registerSide(body, hanging, paired, reference, true);
  return registerSide(body, first, paired, reference, false);
}
