/**
 * Hex Grid Operations
 * Create and manage hex grids for gameplay.
 */

import type {
  IHexCoordinate,
  IHex,
  IHexGrid,
  IHexGridConfig,
} from '@/types/gameplay';

import { boardHexes, sizeOfGrid } from './boardShape';
import { coordToKey } from './hexMath';

// Grid Creation

/**
 * Create a default hex for a coordinate.
 */
export function createHex(coord: IHexCoordinate): IHex {
  return {
    coord,
    occupantId: null,
    terrain: 'clear',
    elevation: 0,
  };
}

/**
 * Create a clear grid of the given size: a rectangle when it states a half
 * width, a hexagon when it does not.
 * Radius 0 = just center hex (1 hex)
 * Radius 1 = center + 6 neighbors (7 hexes)
 * Radius n = 1 + 3*n*(n+1) hexes
 */
export function createHexGrid(config: IHexGridConfig): IHexGrid {
  const hexes = new Map<string, IHex>();
  const size = sizeOfGrid({ config });

  for (const coord of boardHexes(size)) {
    const key = coordToKey(coord);
    hexes.set(key, createHex(coord));
  }

  return {
    // A hexagon has no half width at all, so two grids of one size are alike.
    config: size.halfWidth === undefined ? { radius: size.radius } : size,
    hexes,
  };
}

// Grid Queries

/**
 * Get a hex by coordinate.
 * Returns undefined if the coordinate is outside the grid.
 */
export function getHex(
  grid: IHexGrid,
  coord: IHexCoordinate,
): IHex | undefined {
  return grid.hexes.get(coordToKey(coord));
}

/**
 * Check if a coordinate is within the grid bounds.
 */
export function isInBounds(grid: IHexGrid, coord: IHexCoordinate): boolean {
  return grid.hexes.has(coordToKey(coord));
}

/**
 * Check if a hex is occupied.
 */
export function isOccupied(grid: IHexGrid, coord: IHexCoordinate): boolean {
  const hex = getHex(grid, coord);
  return hex?.occupantId !== null && hex?.occupantId !== undefined;
}

/**
 * Get the occupant of a hex.
 */
export function getOccupant(
  grid: IHexGrid,
  coord: IHexCoordinate,
): string | null {
  const hex = getHex(grid, coord);
  return hex?.occupantId ?? null;
}

// Grid Mutations

/**
 * Place a unit on a hex (immutable - returns new grid).
 */
export function placeUnit(
  grid: IHexGrid,
  coord: IHexCoordinate,
  unitId: string,
): IHexGrid {
  const key = coordToKey(coord);
  const existingHex = grid.hexes.get(key);

  if (!existingHex) {
    throw new Error(`Hex at ${key} does not exist in grid`);
  }

  if (existingHex.occupantId !== null) {
    throw new Error(
      `Hex at ${key} is already occupied by ${existingHex.occupantId}`,
    );
  }

  const newHexes = new Map(grid.hexes);
  newHexes.set(key, { ...existingHex, occupantId: unitId });

  return {
    ...grid,
    hexes: newHexes,
  };
}

/**
 * Update a hex's terrain (immutable - returns new grid).
 */
export function setTerrain(
  grid: IHexGrid,
  coord: IHexCoordinate,
  terrain: string,
): IHexGrid {
  const key = coordToKey(coord);
  const existingHex = grid.hexes.get(key);

  if (!existingHex) {
    throw new Error(`Hex at ${key} does not exist in grid`);
  }

  const newHexes = new Map(grid.hexes);
  newHexes.set(key, { ...existingHex, terrain });

  return {
    ...grid,
    hexes: newHexes,
  };
}
