import type { IHexTerrain } from '@/types/gameplay/TerrainTypes';

import { MAP_PRESETS } from '@/constants/scenario/mapPresets';
import { TerrainPreset } from '@/types/encounter';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { hexDistance } from '@/utils/gameplay/hexMath';
import {
  centeredScenarioTiles,
  generateScenarioTerrainMap,
} from '@/utils/gameplay/scenarioTerrain';
import { createGridFromTerrainPreset } from '@/utils/gameplay/sessionTerrain';
import { terrainFeaturesFromString } from '@/utils/gameplay/terrainEncoding';

import { battlefieldFigures, figureWarnings } from '../figures';
import { type Ground, mapOf, ROUGH, water, WOODS } from './maps';

describe('battlefieldFigures', () => {
  it('measures flat ground', () => {
    const each = (n: number) => ({
      walk: n,
      tracked: n,
      wheeled: n,
      hover: n,
    });
    expect(battlefieldFigures(mapOf(8), hexagonOf(8))).toEqual({
      startHexes: { north: each(33), south: each(33) },
      routes: each(3),
      crossing: each(10),
      walkDifference: 0,
      coverDifference: 0,
      heightDifference: 0,
      sightBlocked: 0,
      halfBlockedRange: 15,
      behind: expect.any(Object),
    });
  });

  it('finds no difference in a map that turned half round is itself', () => {
    const south: Record<string, Ground> = {
      '-2,3': WOODS,
      '1,2': { elevation: 2 },
      '-4,6': ROUGH,
      '2,4': { elevation: 1 },
      '-5,7': water(1),
    };
    const turned = mapOf(
      8,
      (q, r) => south[`${q},${r}`] ?? south[`${0 - q},${0 - r}`],
    );
    const figures = battlefieldFigures(turned, hexagonOf(8));
    expect([
      figures.walkDifference,
      figures.coverDifference,
      figures.heightDifference,
    ]).toEqual([0, 0, 0]);
    expect(figures.startHexes.north).toEqual(figures.startHexes.south);
  });

  it('keeps north and south apart', () => {
    const flooded = mapOf(8, (q, r) =>
      r >= 5 && r <= 7 && !(r === 5 && q >= -5 && q <= 3)
        ? water(2)
        : undefined,
    );
    const { startHexes } = battlefieldFigures(flooded, hexagonOf(8));
    expect(startHexes.north.walk).toBe(33);
    expect(startHexes.south.walk).toBe(9);
  });

  it('sees the longer walk of one side and the blocked sight of a ridge', () => {
    const slow = mapOf(8, (_, r) => (r > 1 && r < 5 ? ROUGH : undefined));
    expect(
      battlefieldFigures(slow, hexagonOf(8)).walkDifference,
    ).toBeGreaterThan(0.2);

    const ridge = mapOf(8, (_, r) => (r === 0 ? { elevation: 3 } : undefined));
    const figures = battlefieldFigures(ridge, hexagonOf(8));
    expect(figures.sightBlocked).toBeGreaterThan(0);
    expect(figures.routes.walk).toBe(0);
    expect(figures.crossing.walk).toBe(Infinity);
  });

  it('measures the height of each side', () => {
    const raised = mapOf(8, (_, r) => (r > 0 ? { elevation: 1 } : undefined));
    expect(battlefieldFigures(raised, hexagonOf(8)).heightDifference).toBe(1);
  });

  it('names the side each difference leaves worse off', () => {
    const rows = (sign: 1 | -1, ground: Ground) =>
      mapOf(8, (_, r) => (r * sign > 1 && r * sign < 5 ? ground : undefined));
    const behind = (hexes: IHexTerrain[]) =>
      battlefieldFigures(hexes, hexagonOf(8)).behind;
    // Rows above 0 are the south's, rows below 0 the north's.
    expect(behind(rows(1, ROUGH)).walkDifference).toBe('south');
    expect(behind(rows(-1, ROUGH)).walkDifference).toBe('north');
    // The lower side is worse off, and the side with less cover.
    expect(behind(rows(1, { elevation: 1 })).heightDifference).toBe('north');
    expect(behind(rows(-1, { elevation: 1 })).heightDifference).toBe('south');
    expect(behind(rows(1, WOODS)).coverDifference).toBe('north');
    expect(behind(rows(-1, WOODS)).coverDifference).toBe('south');
  });

  it('counts a ledge as cover for the side it shields only', () => {
    // Shields the south's row behind it; the row before it is in no one's ground.
    const ledge = mapOf(8, (_, r) => (r === 2 ? { elevation: 1 } : undefined));
    expect(
      battlefieldFigures(ledge, hexagonOf(8)).coverDifference,
    ).toBeGreaterThan(0.1);
  });

  it('warns of cover on one side only, and not on the number itself', () => {
    const wooded = mapOf(8, (_, r) => (r > 0 ? WOODS : undefined));
    const figures = battlefieldFigures(wooded, hexagonOf(8));
    expect(figureWarnings(figures)).toContain('coverDifference');

    const onTheNumber = {
      ...figures,
      walkDifference: 0.5,
      coverDifference: 0.35,
      heightDifference: 1.5,
    };
    expect(figureWarnings(onTheNumber)).toEqual([]);
    expect(
      figureWarnings({
        ...figures,
        walkDifference: 0.51,
        coverDifference: 0.36,
        heightDifference: 1.51,
      }),
    ).toEqual(['walkDifference', 'coverDifference', 'heightDifference']);
  });

  const presetHexes = (preset: TerrainPreset): IHexTerrain[] =>
    Array.from(
      createGridFromTerrainPreset(8, preset).hexes.values(),
      ({ coord, elevation, terrain }) => ({
        coordinate: coord,
        elevation,
        features: terrainFeaturesFromString(terrain),
      }),
    );

  it.each([
    ...MAP_PRESETS.map((preset) => ({
      name: preset.id,
      hexes: centeredScenarioTiles(
        8,
        generateScenarioTerrainMap(preset, 1, 8),
      ).filter(
        ({ coordinate }) => hexDistance(coordinate, { q: 0, r: 0 }) <= 8,
      ),
    })),
    ...Object.values(TerrainPreset).map((preset) => ({
      name: preset,
      hexes: presetHexes(preset),
    })),
  ])('measures the preset $name', ({ hexes }) => {
    const figures = battlefieldFigures(hexes, hexagonOf(8));
    expect(figures.sightBlocked).toBeGreaterThanOrEqual(0);
    expect(figures.halfBlockedRange).toBeLessThanOrEqual(15);
  });
});
