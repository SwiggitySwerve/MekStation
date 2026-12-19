/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import type { IMountStyle, MiniatureFamily, VoxelDetail } from '../types';

import { MechPartGroup, type IMechPart } from '../../../tabletop/mechKitParts';
import { moduleGeometry } from '../moduleGeometry';

export const quarter = 4;
export const unitCells = quarter ** 3;
const origin = 2 * quarter + 1;
export const details = [1, 2, 4] as const;
export const sizes = [1, 2, 3] as const;

export function style(
  family: MiniatureFamily,
  size: IMountStyle['size'] = 2,
  rating?: number,
  variant?: string,
): IMountStyle {
  return {
    family,
    size,
    rating,
    variant,
    internal: [
      'electronics',
      'utility',
      'heat-sink',
      'ammo',
      'structure',
    ].includes(family),
  };
}

// Compare volumes on the same quarter grid at all three levels. Leave a
// border of empty cells on each edge so a row never wraps to its neighbour.
export const row = 2 * origin;
export const slice = row * row;
export const cell = (x: number, y: number, z: number): number =>
  x + origin + (z + origin) * row + y * slice;

export function volume(parts: readonly IMechPart[]): Set<number> {
  const cells = new Set<number>();
  for (const { center, size, id } of parts) {
    const [x0, y0, z0] = center.map((c, i) => quarter * (c - size[i] / 2));
    const [x1, y1, z1] = center.map((c, i) => quarter * (c + size[i] / 2));
    for (let x = x0; x < x1; x++)
      for (let y = y0; y < y1; y++)
        for (let z = z0; z < z1; z++) {
          const key = cell(x, y, z);
          if (cells.has(key)) throw new Error('Overlapping voxels in ' + id);
          cells.add(key);
        }
  }
  return cells;
}

export function checkShape(
  input: IMountStyle,
  detail: VoxelDetail,
): Set<number> {
  const parts = moduleGeometry(input, detail);
  expect(new Set(parts.map((part) => part.id)).size).toBe(parts.length);
  expect(
    parts.every(
      (p) =>
        p.id &&
        !p.pitch &&
        !p.roll &&
        !p.yaw &&
        p.bevel === 0 &&
        p.group === MechPartGroup.Upper,
    ),
  ).toBe(true);
  const min = [-2, 0, -2];
  const max = [2, 12, 2];
  const edges = parts.flatMap(({ center, size }) =>
    center.flatMap((c, i) => {
      const lo = c - size[i] / 2;
      const hi = c + size[i] / 2;
      if (!(min[i] <= lo && lo < hi && hi <= max[i]))
        throw new Error(
          'Invalid local extent ' +
            JSON.stringify({ input, detail, i, lo, hi }),
        );
      return [lo * detail, hi * detail];
    }),
  );
  expect(edges.every(Number.isInteger)).toBe(true);
  expect(edges.some((n) => n % 2 !== 0)).toBe(true);
  for (const axis of [0, 2]) {
    const lo = Math.min(...parts.map((p) => p.center[axis] - p.size[axis] / 2));
    const hi = Math.max(...parts.map((p) => p.center[axis] + p.size[axis] / 2));
    expect(Math.abs((lo + hi) / 2)).toBeLessThanOrEqual(0.5);
  }
  // Adjacent runs sharing a whole matching face should be one box.
  const redundant = parts.filter((a) =>
    parts.some(
      (b) =>
        a.material === b.material &&
        a.center.some(
          (c, axis) =>
            c + a.size[axis] / 2 === b.center[axis] - b.size[axis] / 2 &&
            a.center.every(
              (v, i) =>
                i === axis || (v === b.center[i] && a.size[i] === b.size[i]),
            ),
        ),
    ),
  );
  expect(redundant.map((p) => p.id)).toEqual([]);
  const cells = volume(parts);
  for (let x = -4; x < 4; x++)
    for (let z = -4; z < 4; z++)
      if (!cells.has(cell(x, 0, z))) throw new Error('Gap in attachment face');
  const joined = new Set([cell(0, 0, 0)]);
  for (const key of joined)
    for (const delta of [1, -1, row, -row, slice, -slice])
      if (cells.has(key + delta)) joined.add(key + delta);
  expect(joined.size).toBe(cells.size);
  return cells;
}

export const depthOf = (key: number): number => Math.floor(key / slice);

export function cellCoordinates(
  key: number,
): readonly [number, number, number] {
  return [
    ((key % row) - origin) / quarter,
    depthOf(key) / quarter,
    (Math.floor((key % slice) / row) - origin) / quarter,
  ];
}

/** Top and side orthographic silhouettes of the cells from `from` forward. */
export function projectedOutline(
  cells: ReadonlySet<number>,
  from = 0,
): readonly [string, string] {
  const top = new Set<number>();
  const side = new Set<number>();
  for (const key of cells) {
    const y = depthOf(key);
    if (y < from) continue;
    top.add(y * row + (key % row));
    side.add(Math.floor(key / row));
  }
  return [Array.from(top).sort().join(','), Array.from(side).sort().join(',')];
}

export function countFrontIslands(cells: ReadonlySet<number>): number {
  const front = depthOf(Math.max(...cells));
  const tips = new Set(
    Array.from(cells).filter((key) => depthOf(key) === front),
  );
  let islands = 0;
  for (const start of tips) {
    islands++;
    const island = new Set([start]);
    for (const key of island) {
      tips.delete(key);
      for (const delta of [-row, row, -1, 1])
        if (tips.has(key + delta)) island.add(key + delta);
    }
  }
  return islands;
}
