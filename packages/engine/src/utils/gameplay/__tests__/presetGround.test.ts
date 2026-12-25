/** The ready-made terrains look like ground and favour nobody. */
import type { IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { TerrainPreset } from '@/types/encounter';
import { MAX_BATTLE_RADIUS } from '@/types/gameplay/BattleLimits';
import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { standingBuildingOf } from '../buildingShelter';
import { coordToKey, hexNeighbors } from '../hexMath';
import { getMovementStepCostBreakdown } from '../movement/calculations';
import { createGridFromTerrainPreset } from '../sessionTerrain';

const PRESETS = [
  TerrainPreset.LightWoods,
  TerrainPreset.HeavyWoods,
  TerrainPreset.Urban,
  TerrainPreset.Rough,
] as const;
/** Every size a host can type in, and the largest a battle can have. */
const RADII = [
  ...Array.from({ length: 20 }, (_, index) => index + 1),
  MAX_BATTLE_RADIUS,
];

const boards = (preset: TerrainPreset, from = 1) =>
  RADII.filter((radius) => radius >= from).map((radius) => ({
    radius,
    grid: createGridFromTerrainPreset(radius, preset),
  }));

const count = (grid: IHexGrid, terrain: TerrainType, half = 0) =>
  [...grid.hexes.values()].filter(
    (hex) => hex.terrain === terrain && (!half || hex.coord.r * half > 0),
  ).length;

/** What a tracked vehicle can reach from this hex. */
function reach(grid: IHexGrid, start: IHexCoordinate): ReadonlySet<string> {
  const seen = new Set([coordToKey(start)]);
  const open = [start];
  for (let at = open.pop(); at; at = open.pop())
    for (const next of hexNeighbors(at)) {
      const key = coordToKey(next);
      if (seen.has(key) || !grid.hexes.has(key)) continue;
      if (getMovementStepCostBreakdown(grid, next, 'tracked', at).blockedReason)
        continue;
      seen.add(key);
      open.push(next);
    }
  return seen;
}

it.each(PRESETS)('gives %s the same map every time', (preset) => {
  expect(createGridFromTerrainPreset(8, preset)).toEqual(
    createGridFromTerrainPreset(8, preset),
  );
});

it.each(PRESETS)(
  'lets a tank drive from every start hex of %s to the enemy, at every size',
  (preset) => {
    const stuck = boards(preset).flatMap(({ radius, grid }) => {
      const row = Math.min(5, radius);
      const starts = [...grid.hexes.values()].filter(
        ({ coord }) => Math.abs(coord.r) === row,
      );
      const reached = reach(grid, starts[0]!.coord);
      return starts
        .filter(({ coord }) => !reached.has(coordToKey(coord)))
        .map(({ coord }) => `radius ${radius}: ${coordToKey(coord)}`);
    });
    expect(stuck).toEqual([]);
  },
);

it.each<[TerrainPreset, TerrainType, number]>([
  [TerrainPreset.LightWoods, TerrainType.LightWoods, 0.2],
  [TerrainPreset.HeavyWoods, TerrainType.HeavyWoods, 0.33],
  [TerrainPreset.HeavyWoods, TerrainType.LightWoods, 0.17],
  [TerrainPreset.Rough, TerrainType.Rough, 0.6],
])(
  'gives %s its share of %s, as much to each side',
  (preset, terrain, share) => {
    for (const { grid } of boards(preset, 5)) {
      const { size } = grid.hexes;
      expect(Math.abs(count(grid, terrain) / size - share)).toBeLessThan(0.06);
      expect(
        Math.abs(count(grid, terrain, 1) - count(grid, terrain, -1)) / size,
      ).toBeLessThan(0.1);
    }
  },
);

it('puts woods in patches', () => {
  for (const { grid } of boards(TerrainPreset.HeavyWoods, 8)) {
    const woods = [...grid.hexes.values()].filter(
      ({ terrain }) => terrain === TerrainType.HeavyWoods,
    );
    const inPatch = woods.filter(
      ({ coord }) =>
        hexNeighbors(coord).filter(
          (next) =>
            grid.hexes.get(coordToKey(next))?.terrain ===
            TerrainType.HeavyWoods,
        ).length >= 2,
    );
    expect(inPatch.length / woods.length).toBeGreaterThan(0.8);
  }
});

it('gives each connected building of a town one id and a factor of 40', () => {
  for (const { radius, grid } of boards(TerrainPreset.Urban)) {
    const buildings = new Map(
      [...grid.hexes].flatMap(([key, { coord, terrain }]) => {
        const building = standingBuildingOf(terrain);
        return building ? [[key, { coord, ...building }]] : [];
      }),
    );
    if (radius >= 5) expect(buildings.size).toBeGreaterThan(0);
    const blocks = new Map<string | undefined, number>();
    const seen = new Set<string>();
    for (const [key, { coord, buildingId, constructionFactor }] of buildings) {
      expect(buildingId).toBeDefined();
      expect(constructionFactor).toBe(40);
      if (seen.has(key)) continue;
      blocks.set(buildingId, (blocks.get(buildingId) ?? 0) + 1);
      const open = [coord];
      seen.add(key);
      for (let at = open.pop(); at; at = open.pop())
        for (const next of hexNeighbors(at)) {
          const nextKey = coordToKey(next);
          const beside = buildings.get(nextKey);
          if (!beside || seen.has(nextKey)) continue;
          expect(beside.buildingId).toBe(buildingId);
          seen.add(nextKey);
          open.push(next);
        }
    }
    // Two parts that do not touch are two buildings.
    expect([...blocks.values()].every((parts) => parts === 1)).toBe(true);
    // Nothing on the map is a building without a factor.
    expect(
      [...grid.hexes.values()].filter(({ terrain }) =>
        terrain.includes(TerrainType.Building),
      ),
    ).toHaveLength(buildings.size);
  }
});
