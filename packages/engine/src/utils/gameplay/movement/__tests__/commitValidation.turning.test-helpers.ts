import type { IGroundTurnRules } from '@/utils/gameplay/movement/groundTurnRules';

import {
  Facing,
  TerrainType,
  createHexGrid,
  setHex,
  terrainStringFromFeatures,
  type IHexGrid,
} from './reachable.test-helpers';

export const WATER = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);

export const FACINGS: readonly Facing[] = [
  Facing.North,
  Facing.Northeast,
  Facing.Southeast,
  Facing.South,
  Facing.Southwest,
  Facing.Northwest,
];

/** A seeded generator, so a sampled run repeats exactly. */
export function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const TERRAINS = [
  terrainStringFromFeatures([{ type: TerrainType.LightWoods, level: 1 }]),
  terrainStringFromFeatures([{ type: TerrainType.Rough, level: 1 }]),
  WATER,
];

/** Radius 6 with random woods, rough, water and raised hexes off the origin. */
export function randomGrid(random: () => number): IHexGrid {
  let grid = createHexGrid({ radius: 6 });
  for (const hex of grid.hexes.values()) {
    if (hex.coord.q === 0 && hex.coord.r === 0) continue;
    const roll = random();
    if (roll < 0.3) {
      grid = setHex(
        grid,
        hex.coord,
        TERRAINS[Math.floor(random() * TERRAINS.length)],
      );
    } else if (roll < 0.4) {
      grid = setHex(grid, hex.coord, '', 1);
    }
  }
  return grid;
}

export const TRIPOD_TURN_RULES: IGroundTurnRules = {
  turnsAreFree: false,
  onlyFirstOfConsecutiveTurnsCosts: true,
};

/**
 * Two corridors from `(0, 0)` facing North to `(0, 2)`, everything else a cliff.
 * - Straight South over a level-1 hill at `(0, 1)`: 4 entry MP. Turning costs a
 *   biped 3 (total 7), an intact tripod 1 (total 5) and nothing after standing
 *   (total 4).
 * - Flat arc `(1, 0) -> (1, 1) -> (0, 2)`: 3 entry MP. Ending on the path
 *   facing, turns cost a biped 4 (total 7), a tripod 3 (total 6) and 2 after
 *   standing (total 5). Ending facing South, a biped pays 5 (total 8), a tripod
 *   4 (total 7) and 3 after standing (total 6).
 * After standing, the arc's 3 turning MP do not exceed the net North-to-South
 * turn, so a search that prices that turn keeps the arc instead of the 4 MP
 * straight route.
 */
export function twoCorridorGrid(): IHexGrid {
  // Elevation 5 is a cliff no ground 'Mech can climb.
  let grid = createHexGrid({ radius: 4 });
  for (const hex of grid.hexes.values()) {
    grid = setHex(grid, hex.coord, '', 5);
  }
  grid = setHex(grid, { q: 0, r: 0 }, '', 0);
  grid = setHex(grid, { q: 0, r: 2 }, '', 0);
  // Straight South hill: 2 + 2 = 4 entry MP.
  grid = setHex(grid, { q: 0, r: 1 }, '', 1);
  // Flat clear arc: 1 + 1 + 1 = 3 entry MP.
  grid = setHex(grid, { q: 1, r: 0 }, '', 0);
  grid = setHex(grid, { q: 1, r: 1 }, '', 0);
  return grid;
}
