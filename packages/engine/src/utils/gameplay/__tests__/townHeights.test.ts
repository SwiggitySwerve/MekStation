/**
 * What two-level buildings on level ground do to sight, cover and moves in a
 * town, beside the one-level buildings on a level 1 hill of earlier towns.
 */
import { TerrainPreset } from '@/types/encounter';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { coordToKey, hexNeighbors } from '../hexMath';
import { calculateLOS } from '../lineOfSight';
import { getMovementStepCostBreakdown } from '../movement/calculations';
import { createGridFromTerrainPreset } from '../sessionTerrain';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '../terrainEncoding';

type Grid = ReturnType<typeof createGridFromTerrainPreset>;

const town = createGridFromTerrainPreset(6, TerrainPreset.Urban);
const isBuilding = (terrain: string) => terrain.includes(TerrainType.Building);
const hexes = [...town.hexes.values()];
const street = hexes.filter(({ terrain }) => !isBuilding(terrain));

/** The same town with other buildings. */
const withBuildings = (elevation: number, level: number): Grid => ({
  ...town,
  hexes: new Map(
    [...town.hexes].map(([key, hex]) => [
      key,
      isBuilding(hex.terrain)
        ? {
            ...hex,
            elevation,
            terrain: terrainStringFromFeatures(
              terrainFeaturesFromString(hex.terrain).map((feature) => ({
                ...feature,
                level,
              })),
            ),
          }
        : hex,
    ]),
  ),
});
const earlier = withBuildings(1, 1);

const MEK = 1;
const TANK = 0;

/** Every pair of street hexes: whether it is open, and the cover it gives. */
const lines = (grid: Grid, attacker: number, target: number) =>
  street.flatMap((from) =>
    street
      .filter((to) => to !== from)
      .map((to) => {
        const { hasLOS, targetPartialCover } = calculateLOS(
          from.coord,
          to.coord,
          grid,
          undefined,
          undefined,
          {
            attackerId: 'attacker',
            targetId: 'target',
            unitSight: (id) => ({
              heldLevel: 0,
              height: id === 'attacker' ? attacker : target,
              hovers: false,
            }),
          },
        );
        return hasLOS ? (targetPartialCover ? 'cover' : 'open') : 'hidden';
      }),
  );

describe.each([
  ["'Mech", "'Mech", MEK, MEK],
  ["'Mech", 'tank', MEK, TANK],
  ['tank', "'Mech", TANK, MEK],
])('a %s and a %s on the street', (_a, _b, attacker, target) => {
  it('see each other, and have cover, as in earlier towns', () => {
    const now = lines(town, attacker, target);
    expect(now).toContain('open');
    expect(now).toContain('hidden');
    expect(now).toEqual(lines(earlier, attacker, target));
  });
});

it("hides a 'Mech wholly, where one level would only cover its legs", () => {
  expect(lines(town, MEK, MEK)).not.toContain('cover');
  const low = lines(withBuildings(0, 1), MEK, MEK);
  expect(low).toContain('cover');
  expect(low).not.toContain('hidden');
});

it.each([
  ["'Mech", 'walk', {}, 2, 3],
  ['tank', 'tracked', {}, 2, 4],
  ['platoon', 'walk', { movementTerrainProfile: 'infantry' }, 1, 3],
] as const)(
  'lets a %s enter a building without a climb',
  (_unit, mode, options, now, before) => {
    const costs = (grid: Grid) =>
      new Set(
        street.flatMap(({ coord }) =>
          hexNeighbors(coord)
            .filter((next) =>
              isBuilding(town.hexes.get(coordToKey(next))?.terrain ?? ''),
            )
            .map(
              (next) =>
                getMovementStepCostBreakdown(grid, next, mode, coord, options)
                  .mpCost,
            ),
        ),
      );
    expect([...costs(town)]).toEqual([now]);
    expect([...costs(earlier)]).toEqual([before]);
  },
);
