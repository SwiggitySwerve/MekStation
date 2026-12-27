import { describe, it, expect } from '@jest/globals';

import type {
  IHexGrid,
  IHex,
  IHexCoordinate,
} from '@/types/gameplay/HexGridInterfaces';

import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { makeHex as createHex } from './lineOfSight.fixtures.test-helpers';

function createGrid(hexes: IHex[]): IHexGrid {
  const hexMap = new Map<string, IHex>();
  for (const hex of hexes) {
    hexMap.set(coordToKey(hex.coord), hex);
  }
  return {
    config: { radius: 10 },
    hexes: hexMap,
  };
}

describe('lineOfSight', () => {
  describe('terrainFeaturesFromString()', () => {
    it('should parse simple terrain type string', () => {
      const features = terrainFeaturesFromString(TerrainType.HeavyWoods);
      expect(features).toHaveLength(1);
      expect(features[0].type).toBe(TerrainType.HeavyWoods);
      expect(features[0].level).toBe(1);
    });

    it('should parse JSON-encoded feature array', () => {
      const featureArray: ITerrainFeature[] = [
        { type: TerrainType.Building, level: 3, constructionFactor: 40 },
      ];
      const features = terrainFeaturesFromString(JSON.stringify(featureArray));
      expect(features).toHaveLength(1);
      expect(features[0].type).toBe(TerrainType.Building);
      expect(features[0].level).toBe(3);
    });

    it('should return empty array for unknown terrain', () => {
      expect(terrainFeaturesFromString('unknown_terrain')).toEqual([]);
    });
  });

  describe('calculateLOS()', () => {
    const clearGrid = () => createHexGrid({ radius: 3 });

    /** Clear (0,0) next to depth-2 water at (1,0). */
    const adjacentWaterBoard = () =>
      createGrid([
        createHex(0, 0, TerrainType.Clear, 0),
        createHex(1, 0, 'water:2', 0),
      ]);

    it('should return hasLOS=true for adjacent hexes', () => {
      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 1, r: 0 };
      const result = calculateLOS(from, to, clearGrid());

      expect(result.hasLOS).toBe(true);
      expect(result.interveningHexes).toHaveLength(0);
    });

    it('should block adjacent land-to-underwater LOS at depth 2+', () => {
      const grid = adjacentWaterBoard();

      const result = calculateLOS({ q: 0, r: 0 }, { q: 1, r: 0 }, grid);

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 1, r: 0 },
        blockingTerrain: TerrainType.Water,
        interveningHexes: [],
      });
    });

    it('should block adjacent underwater-to-land LOS at depth 2+', () => {
      const underwater: ITerrainFeature[] = [
        { type: TerrainType.Water, level: 2 },
      ];
      const hexes = [
        createHex(0, 0, JSON.stringify(underwater), 0),
        createHex(1, 0, TerrainType.Clear, 0),
      ];
      const grid = createGrid(hexes);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 1, r: 0 }, grid);

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 0, r: 0 },
        blockingTerrain: TerrainType.Water,
        interveningHexes: [],
      });
    });

    it('should allow shallow-water-to-underwater endpoint LOS through this narrow water gate', () => {
      const underwater: ITerrainFeature[] = [
        { type: TerrainType.Water, level: 2 },
      ];
      const hexes = [
        createHex(0, 0, TerrainType.Water, 0),
        createHex(1, 0, JSON.stringify(underwater), 0),
      ];
      const grid = createGrid(hexes);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 1, r: 0 }, grid);

      expect(result.hasLOS).toBe(true);
      expect(result.blockingTerrain).toBeUndefined();
    });

    it('should use explicit endpoint height to allow land-to-waterline depth-2 LOS', () => {
      const grid = adjacentWaterBoard();

      const result = calculateLOS({ q: 0, r: 0 }, { q: 1, r: 0 }, grid, 1, 0);

      expect(result.hasLOS).toBe(true);
      expect(result.blockingTerrain).toBeUndefined();
      expect(result.minimumWaterDepth).toBe(0);
    });

    it('should use explicit endpoint height to block land-to-submerged depth-2 LOS', () => {
      const grid = adjacentWaterBoard();

      const result = calculateLOS({ q: 0, r: 0 }, { q: 1, r: 0 }, grid, 1, -1);

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 1, r: 0 },
        blockingTerrain: TerrainType.Water,
        minimumWaterDepth: 0,
      });
    });

    it.each([
      {
        name: 'underwater-to-underwater LOS across represented clear hexes',
        endDepth: 2,
        middleElevation: 0,
      },
      {
        name: 'underwater-to-shallow-water LOS across represented clear hexes',
        endDepth: 1,
        middleElevation: 0,
      },
      {
        name: 'underwater-to-underwater LOS through elevated represented clear hexes',
        endDepth: 2,
        middleElevation: 2,
      },
    ])('should block $name', ({ endDepth, middleElevation }) => {
      const start: ITerrainFeature[] = [{ type: TerrainType.Water, level: 2 }];
      const end: ITerrainFeature[] = [
        { type: TerrainType.Water, level: endDepth },
      ];
      const hexes = [
        createHex(0, 0, JSON.stringify(start), 0),
        createHex(1, 0, TerrainType.Clear, middleElevation),
        createHex(2, 0, JSON.stringify(end), 0),
      ];
      const grid = createGrid(hexes);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid);

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 1, r: 0 },
        blockingTerrain: TerrainType.Water,
      });
    });

    it.each([1, 2])(
      'should allow underwater-to-underwater LOS across represented depth-%i water',
      (middleDepth) => {
        const underwater: ITerrainFeature[] = [
          { type: TerrainType.Water, level: 2 },
        ];
        const middle: ITerrainFeature[] = [
          { type: TerrainType.Water, level: middleDepth },
        ];
        const hexes = [
          createHex(0, 0, JSON.stringify(underwater), 0),
          createHex(1, 0, JSON.stringify(middle), 0),
          createHex(2, 0, JSON.stringify(underwater), 0),
        ];
        const grid = createGrid(hexes);

        const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid);

        expect(result.hasLOS).toBe(true);
        expect(result.blockedBy).toBeUndefined();
        expect(result.blockingTerrain).toBeUndefined();
      },
    );

    it('should expose minimum water depth metadata across underwater LOS paths', () => {
      const deepWater: ITerrainFeature[] = [
        { type: TerrainType.Water, level: 3 },
      ];
      const shallowWater: ITerrainFeature[] = [
        { type: TerrainType.Water, level: 1 },
      ];
      const hexes = [
        createHex(0, 0, JSON.stringify(deepWater), 0),
        createHex(1, 0, JSON.stringify(shallowWater), 0),
        createHex(2, 0, JSON.stringify(deepWater), 0),
      ];
      const grid = createGrid(hexes);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, -1, -1);

      expect(result.hasLOS).toBe(true);
      expect(result.minimumWaterDepth).toBe(1);
    });

    it('should not block LOS through one heavy woods hex', () => {
      const hexes = [
        createHex(0, 0, TerrainType.Clear, 0),
        createHex(1, 0, TerrainType.HeavyWoods, 0),
        createHex(2, 0, TerrainType.Clear, 0),
        createHex(3, 0, TerrainType.Clear, 0),
      ];
      const grid = createGrid(hexes);

      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 3, r: 0 };
      const result = calculateLOS(from, to, grid);

      expect(result.hasLOS).toBe(true);
      expect(result.blockedBy).toBeUndefined();
      expect(result.blockingTerrain).toBeUndefined();
    });

    const smoke = (level: number) =>
      JSON.stringify([{ type: TerrainType.Smoke, level }]);

    // `path` is the terrain of the hexes between two clear endpoints.
    it.each([
      {
        name: 'cumulative woods density blocks',
        path: [TerrainType.HeavyWoods, TerrainType.LightWoods],
        blockerQ: 2,
        blocker: TerrainType.LightWoods,
      },
      {
        name: 'cumulative smoke density blocks',
        path: [smoke(1), smoke(2)],
        blockerQ: 2,
        blocker: TerrainType.Smoke,
      },
      {
        name: 'mixed woods and smoke density blocks',
        path: [TerrainType.LightWoods, smoke(1), TerrainType.LightWoods],
        blockerQ: 3,
        blocker: TerrainType.LightWoods,
      },
      {
        name: 'two heavy woods hexes block',
        path: [TerrainType.HeavyWoods, TerrainType.HeavyWoods],
        blockerQ: 2,
        blocker: TerrainType.HeavyWoods,
      },
    ])(
      'should return hasLOS=false when $name',
      ({ path, blockerQ, blocker }) => {
        const terrains = [TerrainType.Clear, ...path, TerrainType.Clear];
        const grid = createGrid(
          terrains.map((terrain, q) => createHex(q, 0, terrain, 0)),
        );

        const from: IHexCoordinate = { q: 0, r: 0 };
        const to: IHexCoordinate = { q: terrains.length - 1, r: 0 };
        const result = calculateLOS(from, to, grid);

        expect(result.hasLOS).toBe(false);
        expect(result.blockedBy).toEqual({ q: blockerQ, r: 0 });
        expect(result.blockingTerrain).toBe(blocker);
      },
    );

    /** Clear divided path to (2,-4); `side` is the hex at (0,-1). */
    function dividedBlockerLos(side: IHex) {
      const grid = createGrid([
        createHex(0, 0, TerrainType.Clear, 0),
        side,
        createHex(1, -1, TerrainType.Clear, 0),
        createHex(1, -2, TerrainType.Clear, 0),
        createHex(1, -3, TerrainType.Clear, 0),
        createHex(2, -3, TerrainType.Clear, 0),
        createHex(2, -4, TerrainType.Clear, 0),
      ]);
      return calculateLOS({ q: 0, r: 0 }, { q: 2, r: -4 }, grid);
    }

    it('should use the defender-favorable blocker on represented divided LOS side paths', () => {
      const elevatedBuilding: ITerrainFeature[] = [
        { type: TerrainType.Building, level: 3, constructionFactor: 40 },
      ];
      const result = dividedBlockerLos(
        createHex(0, -1, JSON.stringify(elevatedBuilding), 0),
      );

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 0, r: -1 },
        blockingTerrain: TerrainType.Building,
      });
    });

    /** Divided path to (2,2) with `sideTerrain` on (0,1). */
    function dividedSideGrid(originElevation: number, sideTerrain: string) {
      return createGrid([
        createHex(0, 0, TerrainType.Clear, originElevation),
        createHex(0, 1, sideTerrain, 0),
        createHex(1, 0, TerrainType.Clear, 0),
        createHex(1, 1, TerrainType.Clear, 0),
        createHex(1, 2, TerrainType.Clear, 0),
        createHex(2, 1, TerrainType.Clear, 0),
        createHex(2, 2, TerrainType.Clear, 0),
      ]);
    }

    it('should carry the defender-favorable modifier from represented divided LOS side paths', () => {
      const grid = dividedSideGrid(0, TerrainType.LightWoods);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 2 }, grid);

      expect(result.hasLOS).toBe(true);
      expect(result.interveningTerrainEffects).toEqual([
        {
          coord: { q: 0, r: 1 },
          terrain: TerrainType.LightWoods,
          modifier: 1,
        },
      ]);
    });

    it('should carry represented heavy industrial modifiers from divided TacOps LOS side paths', () => {
      const heavyIndustrial: ITerrainFeature[] = [
        { type: TerrainType.HeavyIndustrial, level: 4 },
      ];
      const grid = dividedSideGrid(3, JSON.stringify(heavyIndustrial));

      const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 2 }, grid, 4, 1, {
        tacOpsLosDiagram: true,
      });

      expect(result.hasLOS).toBe(true);
      expect(result.interveningTerrainEffects).toEqual([
        {
          coord: { q: 0, r: 1 },
          terrain: TerrainType.HeavyIndustrial,
          modifier: 1,
        },
      ]);
    });

    it('should use the defender-favorable elevation blocker on represented divided LOS side paths', () => {
      const result = dividedBlockerLos(createHex(0, -1, TerrainType.Clear, 2));

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 0, r: -1 },
        blockingElevation: 2,
      });
      expect(result.blockingTerrain).toBeUndefined();
    });

    it('should keep LOS clear through a level-1 building equal to mech height', () => {
      const hexes = [
        createHex(0, 0, TerrainType.Clear, 0),
        createHex(1, 0, TerrainType.Building, 0),
        createHex(2, 0, TerrainType.Clear, 0),
      ];
      const grid = createGrid(hexes);

      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 2, r: 0 };
      const result = calculateLOS(from, to, grid);

      expect(result.hasLOS).toBe(true);
      expect(result.blockingTerrain).toBeUndefined();
    });

    /** A straight line of `warehouse-a` hexes from q=0 to `finalQ`. */
    function warehouseLine(level: number, finalQ: number, finalElevation = 0) {
      const terrain = JSON.stringify([
        { type: TerrainType.Building, level, buildingId: 'warehouse-a' },
      ]);
      return createGrid(
        Array.from({ length: finalQ + 1 }, (_, q) =>
          createHex(q, 0, terrain, q === finalQ ? finalElevation : 0),
        ),
      );
    }

    it('should block LOS through more than two represented same-building hexes', () => {
      const grid = warehouseLine(1, 4);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 4, r: 0 }, grid);

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 3, r: 0 },
        blockingTerrain: TerrainType.Building,
      });
    });

    it('should allow LOS through exactly two represented same-building hexes', () => {
      const grid = warehouseLine(1, 3);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 3, r: 0 }, grid);

      expect(result).toMatchObject({
        hasLOS: true,
      });
      expect(result.blockedBy).toBeUndefined();
      expect(result.blockingTerrain).toBeUndefined();
    });

    it('should not let tall same-building terrain self-block before the same-building limit', () => {
      const grid = warehouseLine(3, 3);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 3, r: 0 }, grid);

      expect(result).toMatchObject({
        hasLOS: true,
      });
      expect(result.blockedBy).toBeUndefined();
      expect(result.blockingTerrain).toBeUndefined();
    });

    it('should count represented same-building endpoint elevation differences as building hexes', () => {
      const grid = warehouseLine(1, 3, 1);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 3, r: 0 }, grid);

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 2, r: 0 },
        blockingTerrain: TerrainType.Building,
      });
    });

    it('should count explicit same-building endpoint LOS elevations as building levels', () => {
      const grid = warehouseLine(3, 2);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, 1, 3);

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 1, r: 0 },
        blockingTerrain: TerrainType.Building,
      });
    });

    it('should not count endpoint elevation differences outside the same represented building', () => {
      const fromBuilding: ITerrainFeature[] = [
        { type: TerrainType.Building, level: 1, buildingId: 'warehouse-a' },
      ];
      const toBuilding: ITerrainFeature[] = [
        { type: TerrainType.Building, level: 1, buildingId: 'warehouse-b' },
      ];
      const hexes = [
        createHex(0, 0, JSON.stringify(fromBuilding), 0),
        createHex(1, 0, JSON.stringify(fromBuilding), 0),
        createHex(2, 0, JSON.stringify(fromBuilding), 0),
        createHex(3, 0, JSON.stringify(toBuilding), 1),
      ];
      const grid = createGrid(hexes);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 3, r: 0 }, grid);

      expect(result.hasLOS).toBe(true);
      expect(result.blockedBy).toBeUndefined();
      expect(result.blockingTerrain).toBeUndefined();
    });

    it('should allow LOS over woods from higher elevation', () => {
      const hexes = [
        createHex(0, 0, TerrainType.Clear, 3),
        createHex(1, 0, TerrainType.HeavyWoods, 0),
        createHex(2, 0, TerrainType.Clear, 0),
      ];
      const grid = createGrid(hexes);

      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 2, r: 0 };
      const result = calculateLOS(from, to, grid, 4, 1);

      expect(result.hasLOS).toBe(true);
    });

    /** A level-3 origin with `terrain` at q=2 on level 1, to q=4. */
    function overlookGrid(terrain: string) {
      return createGrid([
        createHex(0, 0, TerrainType.Clear, 3),
        createHex(1, 0, TerrainType.Clear, 0),
        createHex(2, 0, terrain, 1),
        createHex(3, 0, TerrainType.Clear, 0),
        createHex(4, 0, TerrainType.Clear, 0),
      ]);
    }

    it('should gate represented woods terrain effects through TacOps diagram LOS option state', () => {
      const grid = overlookGrid(TerrainType.HeavyWoods);
      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 4, r: 0 };

      const nonDiagram = calculateLOS(from, to, grid, 4, 1, {
        tacOpsLosDiagram: false,
      });
      const diagram = calculateLOS(from, to, grid, 4, 1, {
        tacOpsLosDiagram: true,
      });

      expect(nonDiagram).toMatchObject({
        hasLOS: true,
        interveningTerrainEffects: [],
      });
      expect(diagram).toMatchObject({
        hasLOS: true,
        interveningTerrainEffects: [
          {
            coord: { q: 2, r: 0 },
            terrain: TerrainType.HeavyWoods,
            modifier: 2,
          },
        ],
      });
    });

    it('should preserve diagram-style represented smoke terrain effects by default', () => {
      const grid = overlookGrid(TerrainType.Smoke);
      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 4, r: 0 };

      const result = calculateLOS(from, to, grid, 4, 1);

      expect(result).toMatchObject({
        hasLOS: true,
        interveningTerrainEffects: [
          {
            coord: { q: 2, r: 0 },
            terrain: TerrainType.Smoke,
            modifier: 1,
          },
        ],
      });
    });

    /**
     * Both TacOps modes from a level-3 origin across `count` level-4 `type`
     * hexes and two clear ones.
     */
    function slopeTraces(type: TerrainType, count: number) {
      const terrain = JSON.stringify([{ type, level: 4 }]);
      const end = count + 2;
      const grid = createGrid([
        createHex(0, 0, TerrainType.Clear, 3),
        ...Array.from({ length: count }, (_, i) =>
          createHex(i + 1, 0, terrain, 0),
        ),
        createHex(count + 1, 0, TerrainType.Clear, 0),
        createHex(end, 0, TerrainType.Clear, 0),
      ]);
      const trace = (tacOpsLosDiagram: boolean) =>
        calculateLOS({ q: 0, r: 0 }, { q: end, r: 0 }, grid, 4, 1, {
          tacOpsLosDiagram,
        });
      return { nonDiagram: trace(false), diagram: trace(true) };
    }

    it('should block TacOps diagram LOS after more than two represented heavy industrial hexes', () => {
      const { nonDiagram, diagram } = slopeTraces(
        TerrainType.HeavyIndustrial,
        3,
      );

      expect(nonDiagram).toMatchObject({
        hasLOS: true,
        interveningTerrainEffects: [],
      });
      expect(diagram).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 3, r: 0 },
        blockingTerrain: TerrainType.HeavyIndustrial,
      });
      expect(diagram.interveningTerrainEffects).toEqual([
        {
          coord: { q: 1, r: 0 },
          terrain: TerrainType.HeavyIndustrial,
          modifier: 1,
        },
        {
          coord: { q: 2, r: 0 },
          terrain: TerrainType.HeavyIndustrial,
          modifier: 1,
        },
        {
          coord: { q: 3, r: 0 },
          terrain: TerrainType.HeavyIndustrial,
          modifier: 1,
        },
      ]);
    });

    it('should block TacOps diagram LOS after more than five represented planted fields', () => {
      const { nonDiagram, diagram } = slopeTraces(TerrainType.PlantedField, 6);

      expect(nonDiagram).toMatchObject({
        hasLOS: true,
        interveningTerrainEffects: [],
      });
      expect(diagram).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 6, r: 0 },
        blockingTerrain: TerrainType.PlantedField,
      });
      expect(
        diagram.interveningTerrainEffects.map((effect) => effect.modifier),
      ).toEqual([0, 1, 0, 1, 0, 1]);
    });

    it('should block LOS when pure intervening elevation exceeds the sightline', () => {
      const hexes = [
        createHex(0, 0, TerrainType.Clear, 0),
        createHex(1, 0, TerrainType.Clear, 2),
        createHex(2, 0, TerrainType.Clear, 0),
      ];
      const grid = createGrid(hexes);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid);

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 1, r: 0 },
        blockingElevation: 2,
      });
      expect(result.blockingTerrain).toBeUndefined();
    });

    it('should not block LOS with light woods', () => {
      const hexes = [
        createHex(0, 0, TerrainType.Clear, 0),
        createHex(1, 0, TerrainType.LightWoods, 0),
        createHex(2, 0, TerrainType.Clear, 0),
      ];
      const grid = createGrid(hexes);

      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 2, r: 0 };
      const result = calculateLOS(from, to, grid);

      expect(result.hasLOS).toBe(true);
    });

    it('should handle diagonal lines', () => {
      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 3, r: -3 };
      const result = calculateLOS(from, to, clearGrid());

      expect(result.hasLOS).toBe(true);
      expect(result.interveningHexes.length).toBeGreaterThan(0);
    });

    it('should handle same hex (no intervening)', () => {
      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 0, r: 0 };
      const result = calculateLOS(from, to, clearGrid());

      expect(result.hasLOS).toBe(true);
      expect(result.interveningHexes).toHaveLength(0);
    });

    it('should handle missing hex data as clear terrain', () => {
      const emptyGrid = createGrid([
        createHex(0, 0, TerrainType.Clear, 0),
        createHex(3, 0, TerrainType.Clear, 0),
      ]);

      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 3, r: 0 };
      const result = calculateLOS(from, to, emptyGrid);

      expect(result.hasLOS).toBe(true);
    });

    /** Level-1 endpoints two hexes apart with `features` between them. */
    function featureTrace(features: ITerrainFeature[]) {
      const grid = createGrid([
        createHex(0, 0, TerrainType.Clear, 0),
        createHex(1, 0, JSON.stringify(features), 0),
        createHex(2, 0, TerrainType.Clear, 0),
      ]);
      return calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, 1, 1);
    }

    it('should block LOS with building of specific level', () => {
      const buildingFeature: ITerrainFeature[] = [
        { type: TerrainType.Building, level: 3 },
      ];
      const result = featureTrace(buildingFeature);

      expect(result.hasLOS).toBe(false);
      expect(result.blockingTerrain).toBe(TerrainType.Building);
    });

    it('should use explicit fuel-tank elevation for represented LOS blocking', () => {
      const fuelTankFeature: ITerrainFeature[] = [
        {
          type: TerrainType.Building,
          level: 0,
          fuelTankElevation: 3,
          fuelTankId: 'fuel-tank-a',
        },
      ];
      const genericBuildingFeature: ITerrainFeature[] = [
        { type: TerrainType.Building, level: 0 },
      ];
      const fuelTankResult = featureTrace(fuelTankFeature);
      const genericResult = featureTrace(genericBuildingFeature);

      expect(fuelTankResult).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 1, r: 0 },
        blockingTerrain: TerrainType.Building,
      });
      expect(genericResult.hasLOS).toBe(true);
      expect(genericResult.blockingTerrain).toBeUndefined();
    });

    it('should expose hard building damageable cover providers for represented horizontal cover', () => {
      const hardBuildingFeature: ITerrainFeature[] = [
        {
          type: TerrainType.Building,
          level: 1,
          constructionFactor: 95,
          buildingId: 'hard-building-a',
        },
      ];
      const result = featureTrace(hardBuildingFeature);

      expect(result.hasLOS).toBe(true);
      expect(result.damageableCoverProviders).toEqual([
        expect.objectContaining({
          coord: { q: 1, r: 0 },
          kind: 'building',
          side: 'target',
          terrain: TerrainType.Building,
          height: 1,
          totalElevation: 1,
          constructionFactor: 95,
          buildingId: 'hard-building-a',
          buildingClass: 'hard',
        }),
      ]);
    });

    it('should expose soft fuel-tank damageable cover providers separately from building providers', () => {
      const fuelTankFeature: ITerrainFeature[] = [
        {
          type: TerrainType.Building,
          level: 0,
          fuelTankElevation: 1,
          fuelTankId: 'fuel-tank-a',
        },
      ];
      const softBuildingFeature: ITerrainFeature[] = [
        {
          type: TerrainType.Building,
          level: 1,
          constructionFactor: 40,
          buildingId: 'soft-building-a',
        },
      ];
      const fuelTankResult = featureTrace(fuelTankFeature);
      const softBuildingResult = featureTrace(softBuildingFeature);

      expect(fuelTankResult.hasLOS).toBe(true);
      expect(fuelTankResult.damageableCoverProviders).toEqual([
        expect.objectContaining({
          coord: { q: 1, r: 0 },
          kind: 'fuel-tank',
          side: 'target',
          fuelTankId: 'fuel-tank-a',
          buildingClass: 'soft',
        }),
      ]);
      expect(softBuildingResult.damageableCoverProviders).toEqual([
        expect.objectContaining({
          coord: { q: 1, r: 0 },
          kind: 'building',
          side: 'target',
          buildingId: 'soft-building-a',
          constructionFactor: 40,
          buildingClass: 'soft',
        }),
      ]);
    });

    it('should allow non-adjacent LOS over buildings no higher than the taller endpoint', () => {
      const buildingFeature: ITerrainFeature[] = [
        { type: TerrainType.Building, level: 3 },
      ];
      const hexes = [
        createHex(0, 0, TerrainType.Clear, 3),
        createHex(1, 0, JSON.stringify(buildingFeature), 0),
        createHex(2, 0, TerrainType.Clear, 0),
        createHex(3, 0, TerrainType.Clear, 0),
      ];
      const grid = createGrid(hexes);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 3, r: 0 }, grid, 4, 1);

      expect(result.hasLOS).toBe(true);
      expect(result.blockedBy).toBeUndefined();
      expect(result.blockingTerrain).toBeUndefined();
    });

    it('should block adjacent endpoint LOS when a building is higher than that endpoint', () => {
      const buildingFeature: ITerrainFeature[] = [
        { type: TerrainType.Building, level: 2 },
      ];
      const hexes = [
        createHex(0, 0, TerrainType.Clear, 0),
        createHex(1, 0, JSON.stringify(buildingFeature), 0),
        createHex(2, 0, TerrainType.Clear, 3),
      ];
      const grid = createGrid(hexes);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, 1, 4, {
        tacOpsLosDiagram: false,
      });

      expect(result).toMatchObject({
        hasLOS: false,
        blockedBy: { q: 1, r: 0 },
        blockingTerrain: TerrainType.Building,
      });
      // TacOps LOS1 (the default): 2 >= 1 + (1 + 4) / 2 is false, so the
      // sightline clears (LosEffects.java:1564-1580).
      expect(
        calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, 1, 4).hasLOS,
      ).toBe(true);
    });

    it('should treat represented grounded DropShip occupants as level-10 LOS cover providers', () => {
      const grid = createGrid([
        createHex(0, 0, TerrainType.Clear, 0),
        { ...createHex(1, 0, TerrainType.Clear, 0), occupantId: 'ds-1' },
        createHex(2, 0, TerrainType.Clear, 0),
      ]);

      const result = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, 1, 10, {
        occupants: {
          'ds-1': { id: 'ds-1', unitType: 'DropShip', grounded: true },
        },
      });

      expect(result.hasLOS).toBe(false);
      expect(result.blockedBy).toEqual({ q: 1, r: 0 });
      expect(result.blockingTerrain).toBeUndefined();
      // A blocked line offers no cover to grant or damage.
      expect(result.damageableCoverProviders).toEqual([]);

      const clear = calculateLOS({ q: 0, r: 0 }, { q: 2, r: 0 }, grid, 10, 10, {
        tacOpsLosDiagram: false,
        occupants: {
          'ds-1': { id: 'ds-1', unitType: 'DropShip', grounded: true },
        },
      });
      expect(clear.hasLOS).toBe(true);
      expect(clear.damageableCoverProviders).toEqual([
        expect.objectContaining({
          coord: { q: 1, r: 0 },
          kind: 'grounded-dropship',
          side: 'target',
          height: 10,
          totalElevation: 10,
          unitId: 'ds-1',
          unitType: 'DropShip',
        }),
      ]);
    });

    it('should ignore destroyed, airborne, and non-DropShip occupants for entity-aware LOS cover', () => {
      const cases = [
        ['destroyed DropShip', { unitType: 'DropShip', destroyed: true }],
        ['airborne DropShip', { unitType: 'DropShip', airborne: true }],
        ['non-DropShip', { unitType: 'BattleMech', grounded: true }],
      ] as const;

      for (const [label, occupant] of cases) {
        const grid = createGrid([
          createHex(0, 0, TerrainType.Clear, 0),
          { ...createHex(1, 0, TerrainType.Clear, 0), occupantId: label },
          createHex(2, 0, TerrainType.Clear, 0),
        ]);

        const result = calculateLOS(
          { q: 0, r: 0 },
          { q: 2, r: 0 },
          grid,
          1,
          10,
          { occupants: { [label]: occupant } },
        );

        expect(result.hasLOS).toBe(true);
        expect(result.blockedBy).toBeUndefined();
        expect(result.damageableCoverProviders).toEqual([]);
      }
    });

    it('should not treat occupied or destroyed-token hexes as LOS terrain blockers', () => {
      // Per align-wreck-los-with-megamek: a bare occupantId left behind by a
      // destroyed unit, with no represented occupant data, never blocks.
      const from: IHexCoordinate = { q: 0, r: 0 };
      const to: IHexCoordinate = { q: 3, r: 0 };
      const grid = createGrid([
        createHex(0, 0, TerrainType.Clear, 0),
        {
          ...createHex(1, 0, TerrainType.Clear, 0),
          occupantId: 'destroyed-unit',
        },
        {
          ...createHex(2, 0, TerrainType.Clear, 0),
          occupantId: 'second-destroyed-unit',
        },
        createHex(3, 0, TerrainType.Clear, 0),
      ]);

      const result = calculateLOS(from, to, grid);

      expect(result.hasLOS).toBe(true);
      expect(result.blockedBy).toBeUndefined();
      expect(result.blockingTerrain).toBeUndefined();
      expect(result).not.toHaveProperty('blockingUnit');
    });
  });
});
