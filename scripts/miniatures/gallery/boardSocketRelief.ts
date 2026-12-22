/**
 * Some simplified torso housings bridge a socket that is open on the studio
 * mesh. Restore clearance behind the measured lip, without moving the mount,
 * shrinking the wells or replacing the artist's surrounding armor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  BodyRegion,
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { podCellGeometry } from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import {
  CELL_DEPTH,
  CELL_RETURN_DEPTH,
} from '@/components/gameplay/miniatureAssets/weapons/racks';
import { rotation } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  isPodProfile,
  rimClearance,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISocketPatch } from './boardSocketPatch';
import type { ILauncherOutline } from './launcherOutline';
import type { rosterStatus } from './rosters';
import type { IRemoval, IStripResult } from './types';

import { patchSocket } from './boardSocketEdges';
import { lipHeight } from './launcherClearance';

interface IPair {
  readonly studio: IRemoval;
  readonly board: IRemoval;
}
type Weapons = ReturnType<typeof rosterStatus>['weapons'];

const EPS = 1e-5;

/** The socket floor ends at the insert backing. Blend back into the armor
 * inside the lip, retaining a narrow land all around the original outline.
 * At depth d behind the lip, reduce travel by d * depth / heel. The map
 * stays strictly increasing along the firing axis and is the identity from
 * the heel inwards, so near and far walls never collapse onto one plane. */
function relief(
  face: ILauncherOutline,
  depth: number,
  heel: number,
): ISocketPatch | undefined {
  const { frame, outline, wells } = face;
  if (!wells?.length || !(depth > 0 && depth < heel)) return;
  const margin = Math.min(
    ...wells.map((w) => rimClearance(outline, w.x, w.z) - w.radius),
  );
  if (!(margin > EPS)) return;
  const [r, f, u] = rotation(frame);
  const ratio = depth / heel,
    forward = new Vector3(...f),
    origin = new Vector3(...frame.origin);
  const floor = forward.clone().multiplyScalar(ratio);
  const planes = [{ gradient: floor, offset: depth }];
  const land = margin / 16,
    bevel = margin / 2;
  for (const [i, [x, z]] of outline.entries()) {
    const [a, b] = outline[(i + 1) % outline.length];
    const length = Math.hypot(b - z, a - x);
    if (length <= EPS) return;
    const nx = (z - b) / length,
      nz = (a - x) / length;
    if (outline.some(([s, t]) => nx * (s - x) + nz * (t - z) < -EPS)) return;
    const slope = depth / bevel;
    const gradient = floor
      .clone()
      .addScaledVector(new Vector3(...r), nx * slope)
      .addScaledVector(new Vector3(...u), nz * slope);
    planes.push({ gradient, offset: -slope * (nx * x + nz * z + land) });
  }
  return { origin, forward, ratio, planes };
}

/** Require paired flat inserts and an unobstructed studio opening.
 * A common obstruction may be intentional detail. */
function repair(
  { studio: a, board: b }: IPair,
  high: IStripResult,
  low: IStripResult,
  weapons: Weapons,
): IStripResult | undefined {
  const face = a.face;
  const tower =
    a.kind === 'wells' &&
    a.openings === 10 &&
    a.capTriangles > 0 &&
    b.capTriangles > 0;
  if (
    !face?.wells ||
    face !== b.face ||
    face.outline.length !== 8 ||
    a.kind !== b.kind ||
    (!tower && (a.kind !== 'shell' || ![4, 6].includes(face.wells.length))) ||
    face.frame.scale !== 1 ||
    face.boreSlope ||
    face.ramp ||
    face.projected ||
    face.centerSeam ||
    face.shieldClearance ||
    face.maxSleeveDepth ||
    face.replacementTopInset ||
    face.wells.some((w) => w.extension) ||
    !isPodProfile(face) ||
    a.location !== b.location ||
    a.rear ||
    b.rear ||
    ![L.LEFT_TORSO, L.RIGHT_TORSO, L.CENTER_TORSO].includes(a.location) ||
    a.openings !== face.wells.length ||
    b.openings !== a.openings ||
    a.stockPiece ||
    b.stockPiece ||
    a.cappedRack ||
    b.cappedRack ||
    !a.launcherLift ||
    a.launcherLift !== b.launcherLift ||
    !a.reach ||
    !b.reach
  )
    return;
  const weapon = weapons.find(
    (w) =>
      w.location === a.location &&
      !w.isRearMounted &&
      isLauncherStyle(w.style) &&
      launcherOpenings(w.style) === a.openings,
  );
  if (!weapon) return;
  const reach = Math.min(a.reach, b.reach);
  // The shared tower liner sits behind both casings. Its new cap is
  // the seat, so the small distance from lip to cap limits the cavity,
  // not the full thickness of the insert. Never move the cap itself.
  const room = tower ? reach + a.launcherLift : reach;
  const fit = podCellGeometry(
    {
      width: face.width,
      height: face.height,
      front: room + HEEL_INSET,
      profile: face,
    },
    tower ? room + 2 * HEEL_INSET : reach,
    weapon.style,
    BodyRegion.Torso,
  );
  if (!fit?.measured || (tower ? fit.depthScale >= 1 : fit.depthScale !== 1))
    return;
  const heel = tower ? reach : fit.diameter * CELL_DEPTH;
  if (!tower && !(heel < reach)) return;
  const depth = tower
    ? fit.diameter * fit.depthScale * CELL_RETURN_DEPTH
    : fit.recess;
  const highPlate = lipHeight(face, high.surfaces, -depth);
  const lowPlate = lipHeight(face, low.surfaces, -depth);
  if (
    !highPlate ||
    highPlate.blocked ||
    !lowPlate?.blocked ||
    lowPlate.peak >= -EPS
  )
    return;
  // Require a studio back wall under a measured opening within the original reach.
  const backing = lipHeight(face, high.surfaces, -a.reach - a.launcherLift);
  if (!backing?.blocked) return;
  const patch = relief(face, depth, heel);
  if (!patch) return;
  const surfaces = patchSocket(low.surfaces, patch);
  if (
    !surfaces ||
    lipHeight(face, surfaces, -depth + 2 * EPS)?.blocked !== false
  )
    return;
  return { ...low, surfaces };
}

export function relieveBoardSockets(
  pairs: readonly IPair[],
  high: IStripResult,
  low: IStripResult,
  weapons: Weapons,
): IStripResult {
  let board = low;
  for (const pair of pairs) board = repair(pair, high, board, weapons) ?? board;
  return board;
}
