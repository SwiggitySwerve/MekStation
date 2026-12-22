/**
 * Lift a double-row roof insert inside its own lip when the retained
 * visor crosses the bottom mouths on both artist meshes.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { transformByFrame } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  BodyRegion,
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  isPodProfile,
  type IPodWell,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { rosterStatus } from './rosters';
import type { IRemoval } from './types';

import { touches } from './repairFragments';
import { galleryEyes } from './stripMesh';

type Mesh = readonly IMiniatureSurface[];

/** The caller already confirmed the shared lip and all original openings.
 * Keep those raw measurements in each strip. Change only the paired fit. */
export function clearRoofRow(
  studio: IRemoval,
  board: IRemoval,
  high: Mesh,
  low: Mesh,
  weapons: ReturnType<typeof rosterStatus>['weapons'],
): { studio: IRemoval; board: IRemoval } | undefined {
  const face = studio.face;
  if (
    !face?.wells ||
    ![studio, board].every(
      (r) =>
        r.location === L.CENTER_TORSO &&
        !r.rear &&
        !r.stockPiece &&
        !r.cappedRack &&
        r.kind === 'shell' &&
        r.openings === 10 &&
        r.face?.wells?.length === r.openings &&
        !r.face.boreSlope &&
        !r.face.ramp &&
        !r.face.projected &&
        !r.face.shieldClearance &&
        !r.face.centerSeam &&
        !r.face.wells.some((w) => w.extension) &&
        r.face.frame.scale === 1 &&
        isPodProfile(r.face) &&
        r.width > 2 * r.height,
    )
  )
    return;
  const stock = weapons.filter(
    (w) => w.location === studio.location && !w.isRearMounted,
  );
  if (
    stock.length !== 1 ||
    !isLauncherStyle(stock[0].style) ||
    launcherOpenings(stock[0].style) !== studio.openings
  )
    return;
  const { style } = stock[0];
  const row = (sign: number) =>
    face.wells!.filter((w) => sign * w.z > w.radius).sort((a, b) => a.x - b.x);
  const lower = row(-1),
    upper = row(1);
  const radius = Math.min(...face.wells.map((w) => w.radius));
  if (
    lower.length !== 5 ||
    upper.length !== 5 ||
    lower.some((w, i) => Math.abs(w.x - upper[i].x) > radius / 4)
  )
    return;
  const meshes = [high, low];
  for (const mesh of meshes) {
    const { eye } = galleryEyes(mesh, G.Upper);
    if (
      !eye.has ||
      face.frame.origin[1] >= eye.lo[1] ||
      face.frame.origin[2] - face.height / 2 <= eye.hi[2]
    )
      return;
  }
  const inverse = invertFrame(face.frame);
  const local = meshes.map((mesh) => transformByFrame(mesh, inverse));
  const front = Math.max(
    ...local.flatMap((mesh) =>
      [G.Upper, G.Lower].map((g) => groupBounds(mesh, g).hi[1]),
    ),
  );
  if (front <= 0) return;
  const blocked = (
    mesh: Mesh,
    x: number,
    z: number,
    r: number,
    back: number,
  ) => {
    const box = new Box3(
      new Vector3(x - r, back, z - r),
      new Vector3(x + r, front, z + r),
    );
    return mesh.some((s) => touches(box, s));
  };
  // A projecting visor must obstruct the interior of the three middle
  // bores. Touching only an outer corner is not enough to move a row.
  if (
    !local.every((mesh) =>
      lower
        .slice(1, -1)
        .every(({ x, z }) => blocked(mesh, x, z - 0.75 * radius, 0, 0)),
    )
  )
    return;
  const original = profileCells(face, style, BodyRegion.Torso);
  // Keep the entire sleeve width clear back into the insert. Try small
  // increments up to half a bore radius, keeping both rows the same size.
  const clear = (well: IPodWell) =>
    local.every((mesh) => !blocked(mesh, well.x, well.z, well.radius, -radius));
  if (!upper.every(clear)) return;
  for (let step = 1; step <= 8; step++) {
    const roofRowLift = (radius * step) / 16;
    const wells = face.wells.map((w) =>
      w.z < 0 ? { ...w, z: w.z + roofRowLift } : w,
    );
    const fitted = { ...face, wells };
    if (!isPodProfile(fitted)) return;
    if (!wells.every((w) => w.z > 0 || clear(w))) continue;
    const cells = profileCells(fitted, style, BodyRegion.Torso);
    if (cells.some((w, i) => Math.abs(w.radius - original[i].radius) > 1e-6))
      return;
    const place = (r: IRemoval) => ({ ...r, face: fitted, roofRowLift });
    return { studio: place(studio), board: place(board) };
  }
}
