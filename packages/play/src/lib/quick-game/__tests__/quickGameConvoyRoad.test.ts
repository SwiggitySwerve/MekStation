/** A convoy's trucks can drive to the far edge whatever ground is chosen. */
import { loadEnemyForces } from '@/constants/scenario/rats';
import { createGridFromGeneratedMap } from '@/engine/GameEngine.helpers';
import { scenarioGenerator } from '@/services/generators';
import {
  createQuickGameInstance,
  type IQuickGameInstance,
} from '@/types/quickgame';
import { BiomeType } from '@/types/scenario';
import { findPath } from '@/utils/gameplay/movement/pathfinding';

import { withConvoyRoad } from '../quickGameConvoyRoad';
import { quickGameScenarioRequest } from '../quickGameOpponent';

beforeAll(loadEnemyForces);

/** How many of six start hexes reach the middle of the far edge on wheels. */
function hexesWithAWay(
  scenarioType: 'ConvoyEscort' | 'ConvoyRaid',
  biome: BiomeType,
  seed: number,
  road: boolean,
): number {
  const game: IQuickGameInstance = createQuickGameInstance();
  const scenarioConfig = { ...game.scenarioConfig, scenarioType, biome };
  const { mapPreset, generatedMap } = scenarioGenerator.generate(
    quickGameScenarioRequest({ ...game, scenarioConfig }, seed),
  );
  const { radius } = mapPreset;
  const grid = createGridFromGeneratedMap(
    radius,
    road
      ? withConvoyRoad(generatedMap!, radius, scenarioConfig)
      : generatedMap!,
  );
  const ahead = scenarioType === 'ConvoyEscort' ? -1 : 1;
  return [-2, -1, 0, 1, 2, 3].filter(
    (q) =>
      findPath({
        grid,
        start: { q, r: -5 * ahead },
        end: { q: 0, r: radius * ahead },
        maxCost: Infinity,
        movementType: 'wheeled',
      }) !== null,
  ).length;
}

it.each(Object.values(BiomeType))('gives a convoy a road over %s', (biome) => {
  for (let seed = 1; seed <= 8; seed++) {
    expect(hexesWithAWay('ConvoyEscort', biome, seed, true)).toBe(6);
    expect(hexesWithAWay('ConvoyRaid', biome, seed, true)).toBe(6);
  }
});

it('is needed: some swamps shut every truck in', () => {
  const ways = [1, 2, 3, 4, 5, 6, 7, 8].map((seed) =>
    hexesWithAWay('ConvoyEscort', BiomeType.Swamp, seed, false),
  );
  expect(ways).toContain(0);
});

it('leaves a game without a convoy its map', () => {
  const map = { grid: [] };
  expect(withConvoyRoad(map, 7, undefined)).toBe(map);
});
