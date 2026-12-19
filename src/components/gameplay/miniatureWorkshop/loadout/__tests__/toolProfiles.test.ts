import type { IMountStyle, VoxelDetail } from '../types';

/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import { moduleGeometry } from '../moduleGeometry';
import { cellCoordinates, sizes, style, volume } from './moduleGeometryChecks';

const fine = [2, 4] as const;

function cells(
  variant: string,
  size: IMountStyle['size'],
  detail: VoxelDetail,
) {
  const parts = moduleGeometry(
    style('melee', size, undefined, variant),
    detail,
  );
  return Array.from(volume(parts), cellCoordinates);
}

const span = (values: readonly number[]) =>
  values.length ? Math.max(...values) - Math.min(...values) + 0.25 : 0;

describe.each(sizes)('hatchet head at size %i', (size) => {
  it.each(fine)(
    'thins from the eye to a long cutting edge at %i×',
    (detail) => {
      // Everything under the haft and clear of the socket is the head.
      const head = cells('hatchet', size, detail).filter(
        ([, y, z]) => y >= 2 && z < 1,
      );
      const layers = [0.5, -0.5, -1.25, -2].map((z) =>
        head.filter((c) => c[2] === z),
      );
      const thick = layers.map((layer) => span(layer.map((c) => c[0])));
      const long = layers.map((layer) => span(layer.map((c) => c[1])));
      const where = JSON.stringify({ size, detail, thick, long });
      for (let i = 1; i < layers.length; i++) {
        expect([where, thick[i] <= thick[i - 1]]).toEqual([where, true]);
        expect([where, long[i] >= long[i - 1]]).toEqual([where, true]);
      }
      expect([where, new Set(thick).size]).toEqual([where, detail]);
      expect([where, thick[3]]).toEqual([where, 2 / detail]);
      expect([where, long[3] - long[0] >= 2]).toEqual([where, true]);
    },
  );
});

describe.each(sizes)('mining drill at size %i', (size) => {
  const end = 4 + size * 2;

  it.each(fine)(
    'narrows in steps from the chuck to a point at %i×',
    (detail) => {
      const bit = cells('drill', size, detail);
      const reach = [3.25, end - 1.75, end - 0.75, end + 0.25].map((y) =>
        Math.max(
          0,
          ...bit
            .filter((c) => c[1] === y)
            .flatMap(([x, , z]) => [x + 0.25, -x, z + 0.25, -z]),
        ),
      );
      const where = JSON.stringify({ size, detail, reach });
      for (let i = 1; i < reach.length; i++)
        expect([where, reach[i] < reach[i - 1]]).toEqual([where, true]);
      expect([where, reach[3]]).toEqual([where, 1 / detail]);
    },
  );

  it.each(fine)('winds repeated flights round every side at %i×', (detail) => {
    const bit = cells('drill', size, detail);
    // Sight down each side just outside the core and note where flights start.
    const starts = (
      [
        [1.25, 0],
        [0, 1.25],
        [-1.5, 0],
        [0, -1.5],
      ] as const
    ).map(([x, z]) => {
      const ridge = new Set(
        bit
          .filter((c) => c[0] === x && c[2] === z && c[1] >= 3)
          .map((c) => c[1]),
      );
      return Array.from(ridge)
        .filter((y) => !ridge.has(y - 0.25))
        .sort((a, b) => a - b);
    });
    const where = JSON.stringify({ size, detail, starts });
    // Each side shows a ridge and a groove for every unit of the thread.
    for (const side of starts)
      expect([where, side.length >= size + 1]).toEqual([where, true]);
    // A helix, not rings: the neighbouring side starts later along the bit.
    expect([where, starts[1][0] > starts[0][0]]).toEqual([where, true]);
    expect([where, starts[3][0] >= starts[1][0]]).toEqual([where, true]);
  });
});
