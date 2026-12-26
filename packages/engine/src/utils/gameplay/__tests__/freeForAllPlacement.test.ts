import { GameSide } from '@/types/gameplay';

import { freeForAllPlacements } from '../freeForAllPlacement';
import { coordToKey, hexDistance } from '../hexMath';
import { hiddenDeployRow } from '../hiddenDeployRow';
import { groundedDropShipFootprint } from '../unitFootprint';
import { DEFAULT_SENSOR_RANGE } from '../visibility';

const SIDES = Object.values(GameSide);
const CENTER = { q: 0, r: 0 };

it.each([3, 4, 5, 6, 7, 8])(
  'keeps %d sides apart, also with four units each',
  (count) => {
    const units = SIDES.slice(0, count).flatMap((side) =>
      Array.from({ length: 4 }, () => ({ side })),
    );
    const placed = freeForAllPlacements(units, 20);
    expect(new Set(placed.map((p) => coordToKey(p.position))).size).toBe(
      units.length,
    );
    for (const [i, a] of placed.entries())
      for (const [j, b] of placed.entries())
        if (units[i]!.side !== units[j]!.side)
          expect(hexDistance(a.position, b.position)).toBeGreaterThan(1);
  },
);

it.each([
  [3, 7],
  [4, 8],
  [5, 10],
  [6, 12],
  [8, 16],
])('starts %d sides that hide out of sensor range on radius %d', (count, r) => {
  const units = SIDES.slice(0, count).map((side) => ({ side }));
  const row = hiddenDeployRow(r, count);
  const placed = freeForAllPlacements(units, r, undefined, row);
  for (const [i, a] of placed.entries())
    for (const b of placed.slice(i + 1))
      expect(hexDistance(a.position, b.position)).toBeGreaterThan(
        DEFAULT_SENSOR_RANGE,
      );
});

it('stays on the smallest board', () => {
  const placed = freeForAllPlacements(
    SIDES.map((side) => ({ side })),
    3,
  );
  for (const { position } of placed)
    expect(hexDistance(position, CENTER)).toBeLessThanOrEqual(3);
});

it('gives a grounded DropShip seven free hexes', () => {
  const units = SIDES.slice(0, 3).flatMap((side) => [{ side }, { side }]);
  const placed = freeForAllPlacements(units, 8, [
    'footprint',
    'ground',
    'ground',
    'ground',
    'ground',
    'ground',
  ]);
  const ship = groundedDropShipFootprint(placed[0]!.position).map(coordToKey);
  for (const { position } of placed.slice(1))
    expect(ship).not.toContain(coordToKey(position));
});

it('refuses a force that has no room', () => {
  expect(() =>
    freeForAllPlacements(
      Array.from({ length: 60 }, (_, i) => ({ side: SIDES[i % 3]! })),
      3,
    ),
  ).toThrow('Force does not fit its deployment zone');
});
