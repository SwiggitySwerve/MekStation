/**
 * Reads a launcher's tubes off its drawn surfaces, from the front of its bay.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { merge } from '@/components/gameplay/miniatureAssets/surfaces';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import {
  FACE_RIM,
  launcherOpenings,
  podFaceGrid,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { launcherRegion } from '@/components/gameplay/miniatureAssets/weapons/podCellGeometry';
import {
  cellBoreRadius,
  cellGrid,
  MIN_PITCH,
} from '@/components/gameplay/miniatureAssets/weapons/rackCells';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointAnchorKind,
  type IHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { weaponLayout } from '@/components/gameplay/miniatureHierarchy/weaponLayouts';

export type Surfaces = Readonly<ReturnType<typeof merge>>;

export function frameOf(seat: IHardpoint) {
  if (seat.anchor.kind !== HardpointAnchorKind.SEAT) throw Error(seat.id);
  return { seat: { ...seat, anchor: seat.anchor }, rest: seat.anchor.rest };
}

/** Vertices in seat coordinates: x across, y out of the face, z up. */
export function seatPoints(
  { positions: v }: Surfaces[number],
  seat: IHardpoint,
) {
  const local = invertFrame(frameOf(seat).rest);
  return Array.from({ length: v.length / 3 }, (_, i) =>
    applyFrame(local, [v[3 * i], v[3 * i + 1], v[3 * i + 2]]),
  );
}

/** Columns, tube spacing and frame of a launcher on a flat bay plate. */
export function bay(seat: IHardpoint, style: ModuleStyle, tonnage: number) {
  const pod = seat.podFace!;
  expect(pod.profile).toBeUndefined();
  const plate = weaponLayout(seat.weaponLayouts, [style])?.slots[0].plate;
  const { width, height, front } = plate ?? pod;
  const n = launcherOpenings(style);
  const cols =
    plate?.columns ??
    podFaceGrid(style, launcherRegion(seat.location), width, height).columns;
  const mouth =
    gunFactors(style, { tonnage }).mouth! / frameOf(seat).rest.scale;
  const pitch = mouth / MIN_PITCH;
  const across = cols * pitch,
    up = Math.ceil(n / cols) * pitch;
  const { at, step } = cellGrid({
    n,
    cols,
    width: Math.max(width - 2 * FACE_RIM, across),
    height: Math.max(height - 2 * FACE_RIM, up),
  });
  return {
    front,
    mouth,
    // The lip radius of a tube that keeps the printed size.
    printed: cellBoreRadius(step),
    tubes: Array.from({ length: n }, (_, i) => at(i)),
    // The plate where the tubes fit, and outside the tube grid where not.
    width: Math.max(width, across + 2 * FACE_RIM),
    height: Math.max(height, up + 2 * FACE_RIM),
  };
}

/** How far out the first surface is that a ray from the front meets. */
function frontDepth(
  surfaces: Surfaces,
  seat: IHardpoint,
  x: number,
  z: number,
): number {
  let depth = -Infinity;
  for (const surface of surfaces) {
    const points = seatPoints(surface, seat);
    for (let i = 0; i < surface.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((j) => points[surface.indices[i + j]]);
      const area =
        (b[0] - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (b[2] - a[2]);
      if (Math.abs(area) < 1e-9) continue;
      const u =
        ((x - a[0]) * (c[2] - a[2]) - (c[0] - a[0]) * (z - a[2])) / area;
      const v =
        ((b[0] - a[0]) * (z - a[2]) - (x - a[0]) * (b[2] - a[2])) / area;
      if (u < -1e-6 || v < -1e-6 || u + v > 1 + 1e-6) continue;
      depth = Math.max(depth, a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]));
    }
  }
  return depth;
}

/** Nothing stands in front of a tube. Its center reads deep, and every
 * point of its opening reads no further out than the face. */
export function expectOpenTubes(
  surfaces: Surfaces,
  seat: IHardpoint,
  style: ModuleStyle,
  tonnage: number,
) {
  const { front, mouth, tubes } = bay(seat, style, tonnage);
  // Steps along four spokes, closer together than a frame bar is wide.
  const spokes = [0.2, 0.4, 0.6, 0.8, 0.98].flatMap((part) => {
    const r = (part * mouth) / 2;
    return [
      [r, 0],
      [-r, 0],
      [0, r],
      [0, -r],
    ];
  });
  const blocked = tubes.flatMap(({ x, z }, tube) =>
    [[0, 0], ...spokes].flatMap(([dx, dz]) => {
      const depth = frontDepth(surfaces, seat, x + dx, z + dz);
      const limit = dx || dz ? front + 1e-4 : front - 0.05;
      return depth > -Infinity && depth <= limit
        ? []
        : [{ tube, dx, dz, depth, front }];
    }),
  );
  expect(blocked).toEqual([]);
}
