/**
 * Keep an unused hanging wrist socket on its own moving plate at both levels.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  HardpointFacing,
  SectionCutMode,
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

import { reachesInward } from './crossedSleeve';
import { seatContact } from './seats';
import { frontFace } from './stripCandidates';
import { stripMesh } from './stripMesh';
import { closedCascade, createSectionGeometryCheck } from './verifySections';

type Cuts = readonly ISectionCut[];

export function registerDroppedForearm(
  body: readonly IMiniatureSurface[],
  cuts: Cuts,
  paired: readonly IRemoval[],
  reference: readonly ISeatHardpoint[],
): Cuts {
  const [gun] = paired;
  if (
    paired.length !== 1 ||
    gun.location !== L.RIGHT_ARM ||
    gun.kind !== 'trim' ||
    !gun.axis ||
    gun.rear ||
    !reachesInward(gun.axis, 1)
  )
    return cuts;
  const plugs = reference.filter((s) => s.location === L.LEFT_ARM);
  const [seat] = plugs;
  if (
    plugs.length !== 1 ||
    seat.section !== S.LEFT_FOREARM ||
    !seat.customOnly ||
    seat.group !== G.Upper ||
    seat.facing !== HardpointFacing.FRONT ||
    seat.anchor.rest.forward[1] !== 1 ||
    seat.barrelFit ||
    seat.podFace
  )
    return cuts;
  const [forearm, hand, arm, torso] = [
    S.LEFT_FOREARM,
    S.LEFT_HAND,
    S.LEFT_UPPER_ARM,
    S.LEFT_TORSO,
  ].map((id) => {
    const matches = cuts.filter((c) => c.section === id);
    return matches.length === 1 ? matches[0] : undefined;
  });
  if (
    !forearm?.bounds ||
    !hand?.bounds ||
    !arm ||
    !torso ||
    [forearm, hand, arm, torso].some(
      (c) => c.group !== G.Upper || c.mode !== SectionCutMode.CLIP_AND_CAP,
    ) ||
    [forearm, hand].some((c) => !c.clipBounds || c.plane.normal[2] !== -1) ||
    arm.plane.normal[0] !== -1 ||
    torso.plane.normal[0] !== -1 ||
    forearm.bounds.hi[0] !== arm.plane.point[0] ||
    hand.bounds.hi[0] !== arm.plane.point[0]
  )
    return cuts;
  const [x, y, z] = seatContact(seat),
    scale = seat.anchor.rest.scale;
  const elbow = forearm.plane.point[2];
  if (
    !(
      z > elbow + scale &&
      z < elbow + 3 * scale &&
      hand.plane.point[2] < elbow &&
      x + scale < forearm.bounds.hi[0] &&
      x - scale > forearm.bounds.lo[0]
    )
  )
    return cuts;
  const mesh = stripMesh(body, G.Upper);
  const hit = frontFace(mesh, undefined, x, z, 1);
  if (
    hit.shell === undefined ||
    hit.triangle === undefined ||
    mesh.protectedFaces.has(hit.triangle) ||
    Math.abs(hit.depth - y) > scale / 4
  )
    return cuts;
  // The front contact must still lie on the same continuous plate above
  // and below the proposed seam. A new cut cannot supply its own backing.
  for (const dz of [-scale, scale, scale * 1.5]) {
    const edge = frontFace(mesh, undefined, x, z + dz, 1);
    if (edge.shell !== hit.shell || Math.abs(edge.depth - hit.depth) > scale)
      return cuts;
  }
  const [u, v] = forearm.plane.point;
  const next: ISectionCut = {
    ...forearm,
    plane: { ...forearm.plane, point: [u, v, z + scale] },
  };
  const proposed = cuts.map((c) => (c === forearm ? next : c));
  if (
    createSectionGeometryCheck(body)(next).length ||
    !closedCascade(body, proposed, next, C.BIPED)
  )
    return cuts;
  const removed = (section: S, planes: Cuts) =>
    segmentBodySurfaces(body, sectionSubtree(section, C.BIPED), planes)
      .surfaces;
  const after = stripMesh(removed(S.LEFT_FOREARM, proposed), G.Upper);
  if (
    after.shells.length !== mesh.shells.length ||
    frontFace(after, undefined, x, z, 1).shell !== undefined
  )
    return cuts;
  for (const parent of [arm, torso])
    if (
      surfaceDigest(removed(parent.section, cuts)) !==
      surfaceDigest(removed(parent.section, proposed))
    )
      return cuts;
  return proposed;
}
