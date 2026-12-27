import type { IHex, IHexCoordinate, IHexGrid } from '@/types/gameplay';

import { Facing, MovementType } from '@/types/gameplay';
import { createMinimalGrid } from '@/utils/gameplay/sessionTerrain';

import type { IAIUnitState, IMove, IWeapon } from '../ai/types';

export function makeWeapon(
  overrides: Partial<IWeapon> & { id: string },
): IWeapon {
  return {
    name: overrides.id,
    damage: 5,
    heat: 3,
    minRange: 0,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    ammoPerTon: 0,
    destroyed: false,
    ...overrides,
  };
}

export function makeUnit(
  overrides: Partial<IAIUnitState> & { unitId: string },
): IAIUnitState {
  return {
    position: { q: 0, r: 0 },
    facing: Facing.North,
    heat: 0,
    weapons: [],
    ammo: {},
    destroyed: false,
    gunnery: 4,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    ...overrides,
  };
}

export function makeMove(
  overrides: Partial<IMove> & { destination: IHexCoordinate },
): IMove {
  return {
    facing: Facing.North,
    movementType: MovementType.Walk,
    mpCost: 1,
    heatGenerated: 1,
    ...overrides,
  };
}

/** A clear, flat board with terrain and elevation set by `"q,r"` key. */
export function gridWith(
  radius: number,
  terrainAt: Record<string, string> = {},
  elevationAt: Record<string, number> = {},
): IHexGrid {
  const grid = createMinimalGrid(radius);
  return {
    ...grid,
    hexes: new Map<string, IHex>(
      Array.from(grid.hexes, ([key, hex]) => [
        key,
        {
          ...hex,
          terrain: terrainAt[key] ?? hex.terrain,
          elevation: elevationAt[key] ?? hex.elevation,
        },
      ]),
    ),
  };
}

export const makeGrid = (
  radius: number,
  terrainOverrides: Map<string, string> = new Map(),
): IHexGrid => gridWith(radius, Object.fromEntries(terrainOverrides));
