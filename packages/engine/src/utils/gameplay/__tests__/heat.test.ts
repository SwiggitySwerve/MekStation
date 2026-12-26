/**
 * Tests for heat utility functions
 */

import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { createHexGrid, setTerrain } from '@/utils/gameplay/hexGrid';

import {
  getWaterCoolingBonus,
  getTerrainHeatEffect,
  getGridTerrainHeatEffect,
} from '../heat';

describe('getWaterCoolingBonus', () => {
  // MegaMek 48fcb2f64, Mek.java:2408-2429. Prone units are submerged even at depth 1.
  it.each([
    [0, 0],
    [3, 3],
    [5, 5],
    [6, 6],
    [7, 6],
  ])('uses %i working capacity for a submerged unit', (capacity, bonus) => {
    expect(getWaterCoolingBonus(2, capacity)).toBe(bonus);
    expect(getWaterCoolingBonus(1, capacity, true)).toBe(bonus);
    expect(getWaterCoolingBonus(0, capacity, true)).toBe(0);
  });

  it('should return 0 for negative depth', () => {
    expect(getWaterCoolingBonus(-1, 10)).toBe(0);
  });
});

describe('getTerrainHeatEffect', () => {
  it('should return 0 for clear terrain', () => {
    const terrain: ITerrainFeature[] = [{ type: TerrainType.Clear, level: 0 }];
    expect(getTerrainHeatEffect(terrain)).toBe(0);
  });

  it('leaves the cooling of water to the heat phase', () => {
    const terrain: ITerrainFeature[] = [
      { type: TerrainType.Water, level: 1 },
      { type: TerrainType.Clear, level: 0 },
    ];
    expect(getTerrainHeatEffect(terrain)).toBe(0);
  });

  it('should return 5 for fire terrain', () => {
    const terrain: ITerrainFeature[] = [{ type: TerrainType.Fire, level: 1 }];
    expect(getTerrainHeatEffect(terrain)).toBe(5);
  });
});

describe('getGridTerrainHeatEffect', () => {
  it('reads fire terrain heat from the live hex grid', () => {
    const grid = setTerrain(
      createHexGrid({ radius: 1 }),
      { q: 0, r: 0 },
      TerrainType.Fire,
    );

    expect(getGridTerrainHeatEffect(grid, { q: 0, r: 0 })).toBe(5);
  });
});
