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
  calculateHeatDissipation,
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
    expect(getTerrainHeatEffect(terrain, 10)).toBe(0);
  });

  it('should handle multiple terrain features', () => {
    const terrain: ITerrainFeature[] = [
      { type: TerrainType.Water, level: 1 },
      { type: TerrainType.Clear, level: 0 },
    ];
    expect(getTerrainHeatEffect(terrain, 10)).toBe(-2);
  });

  it('should return 5 for fire terrain', () => {
    const terrain: ITerrainFeature[] = [{ type: TerrainType.Fire, level: 1 }];
    expect(getTerrainHeatEffect(terrain, 10)).toBe(5);
  });
});

describe('getGridTerrainHeatEffect', () => {
  it('reads fire terrain heat from the live hex grid', () => {
    const grid = setTerrain(
      createHexGrid({ radius: 1 }),
      { q: 0, r: 0 },
      TerrainType.Fire,
    );

    expect(getGridTerrainHeatEffect(grid, { q: 0, r: 0 }, 10)).toBe(5);
  });

  it('parses tagged water depth as cooling', () => {
    const grid = setTerrain(
      createHexGrid({ radius: 1 }),
      { q: 0, r: 0 },
      'water:2',
    );

    expect(getGridTerrainHeatEffect(grid, { q: 0, r: 0 }, 10)).toBe(-6);
  });
});

describe('calculateHeatDissipation', () => {
  it('should ignore non-water terrain for dissipation bonus', () => {
    const terrain: ITerrainFeature[] = [
      { type: TerrainType.Fire, level: 1 },
      { type: TerrainType.Clear, level: 0 },
    ];
    expect(calculateHeatDissipation(10, terrain)).toBe(10);
  });

  it('should handle zero base heat sinks', () => {
    const terrain: ITerrainFeature[] = [{ type: TerrainType.Water, level: 1 }];
    expect(calculateHeatDissipation(0, terrain)).toBe(2);
  });
});
