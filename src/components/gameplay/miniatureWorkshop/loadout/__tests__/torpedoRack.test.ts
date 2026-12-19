import type { IMountStyle, VoxelDetail } from '../types';

/**
 * Compare the Fitted torpedo and LRM housings at the same rating.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import { moduleGeometry } from '../moduleGeometry';
import {
  checkShape,
  countFrontIslands,
  depthOf,
  details,
  projectedOutline as outline,
  quarter,
  sizes,
  slice,
  style,
  unitCells,
  volume,
} from './moduleGeometryChecks';

const ratings = [undefined, 4, 5, 10, 15, 20] as const;

const missile = (
  size: IMountStyle['size'],
  rating?: number,
  variant?: string,
): IMountStyle => style('missile', size, rating, variant);

// The housing starts two units out, past the join, the collar and the link.
const housing = 2 * quarter;
// Measure the shared mask on the reference rack to avoid repeating its sizing rule.
function maskOf(
  size: IMountStyle['size'],
  rating: number | undefined,
  detail: VoxelDetail,
) {
  const mask = moduleGeometry(missile(size, rating, 'lrm'), detail).find(
    (p) => p.id === 'mask',
  );
  if (!mask) throw new Error('Missing launcher mask');
  return (mask.center[1] - mask.size[1] / 2) * quarter;
}
const cellsOf = (input: IMountStyle, detail: VoxelDetail) =>
  volume(moduleGeometry(input, detail));
const frontOf = (cells: ReadonlySet<number>) => depthOf(Math.max(...cells));
const layerOf = (cells: ReadonlySet<number>, y: number) =>
  Array.from(cells)
    .filter((key) => depthOf(key) === y)
    .map((key) => key % slice)
    .sort((a, b) => a - b);

function each(
  visit: (
    size: IMountStyle['size'],
    rating: number | undefined,
    detail: VoxelDetail,
    where: string,
  ) => void,
) {
  for (const size of sizes)
    for (const rating of ratings)
      for (const detail of details)
        visit(size, rating, detail, JSON.stringify({ size, rating, detail }));
}

it('gives the torpedo rack its own housing from above and from the side', () => {
  each((size, rating, detail, where) => {
    const torpedo = cellsOf(missile(size, rating, 'torpedo'), detail);
    for (const other of ['lrm', 'extended', 'narc', 'thunderbolt']) {
      const rack = cellsOf(missile(size, rating, other), detail);
      const mine = outline(torpedo, housing);
      const theirs = outline(rack, housing);
      for (const axis of [0, 1])
        expect([where, other, axis, mine[axis] === theirs[axis]]).toEqual([
          where,
          other,
          axis,
          false,
        ]);
    }
    // A stripe is not a different housing. The plain 1x solids differ too.
    const solid = cellsOf(missile(size, rating, 'torpedo'), 1);
    const plain = cellsOf(missile(size, rating, 'lrm'), 1);
    let apart = 0;
    for (const key of solid)
      if (depthOf(key) >= housing && !plain.has(key)) apart++;
    for (const key of plain)
      if (depthOf(key) >= housing && !solid.has(key)) apart++;
    expect([where, apart >= 6 * unitCells]).toEqual([where, true]);
  });
});

// Negative control: the comparison above must report racks that share a
// housing as the same, or it would pass for any pair of models.
it('reports the racks that share the standard housing as the same', () => {
  each((size, rating, detail, where) => {
    const standard = outline(
      cellsOf(missile(size, rating, 'lrm'), detail),
      housing,
    );
    for (const variant of ['extended', 'narc', 'thunderbolt'])
      expect([
        where,
        variant,
        outline(cellsOf(missile(size, rating, variant), detail), housing),
      ]).toEqual([where, variant, standard]);
  });
});

it('keeps the tube face, reach, envelope and mounting base of the LRM rack', () => {
  each((size, rating, detail, where) => {
    const torpedo = cellsOf(missile(size, rating, 'torpedo'), detail);
    const rack = cellsOf(missile(size, rating, 'lrm'), detail);
    const front = frontOf(torpedo);
    expect([where, front]).toEqual([where, frontOf(rack)]);
    // The same tubes on the same grid, and the same mask behind them.
    const mask = maskOf(size, rating, detail);
    for (let y = mask; y <= front; y++)
      expect([where, y, layerOf(torpedo, y)]).toEqual([
        where,
        y,
        layerOf(rack, y),
      ]);
    // The mounting base is still the join, the torpedo tab and the link.
    const base = volume(
      moduleGeometry(missile(size, rating, 'torpedo'), detail).filter((part) =>
        ['join', 'tab', 'link'].includes(part.id),
      ),
    );
    expect(base.size).toBe(10 * unitCells);
    for (let y = 0; y < housing; y++)
      expect([where, y, layerOf(torpedo, y)]).toEqual([
        where,
        y,
        layerOf(base, y),
      ]);
    checkShape(missile(size, rating, 'torpedo'), detail);
  });
});

it('counts fifteen separate tubes on the LRT 15 at 4×', () => {
  const cells = cellsOf(missile(2, 15, 'torpedo'), 4);
  expect(countFrontIslands(cells)).toBe(15);
});

it('adds detail to the torpedo housing at each finer level', () => {
  for (const size of sizes)
    for (const rating of ratings) {
      let previous = 0;
      for (const detail of details) {
        const cells = cellsOf(missile(size, rating, 'torpedo'), detail);
        const mask = maskOf(size, rating, detail);
        const body = Array.from(cells).filter(
          (key) => depthOf(key) >= housing && depthOf(key) < mask,
        ).length;
        expect(body).toBeGreaterThan(previous);
        previous = body;
      }
    }
});
