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
