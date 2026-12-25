/**
 * What burns or cools a unit on the ground does not reach an aircraft in the
 * air (MegaMek 48fcb2f64a1b, HeatResolver.java:253-258).
 */
import type { IGameEvent, IHeatPayload } from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { runHeatPhase } from '@/simulation/runner/phases/postCombat';
import { GameEventType, GamePhase } from '@/types/gameplay';
import {
  TerrainType,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { catalogBattle } from './catalogBattle';

const MECH = 'battlemechs/2-star-league/standard/Firestarter FS9-H';
const FIGHTER = 'aerospace/Ahab AHB-443';

/** Heat and cooling of the fighter's turn, played and simulated. */
function turnOver(below: ITerrainFeature) {
  const { session } = catalogBattle(MECH, 1, FIGHTER);
  const grid = session.getGrid();
  const terrain = terrainStringFromFeatures([below]);
  for (const [key, hex] of grid.hexes) grid.hexes.set(key, { ...hex, terrain });
  const simulated: IGameEvent[] = [];
  runHeatPhase({
    state: session.getSession().currentState,
    events: simulated,
    gameId: 'simulated',
    random: new SeededRandom(7),
    grid,
  });
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Initiative);
  return [session.getSession().events, simulated].map((events) =>
    events
      .filter(
        ({ type }) =>
          type === GameEventType.HeatGenerated ||
          type === GameEventType.HeatDissipated,
      )
      .map(({ payload }) => payload as IHeatPayload)
      .filter(({ unitId }) => unitId === 'target')
      .map(({ source, amount }) => [source, amount]),
  );
}

it.each([
  ['a fire', { type: TerrainType.Fire, level: 1 }],
  ['deep water', { type: TerrainType.Water, level: 2 }],
])('leaves the heat of an aircraft over %s as over open ground', (_, below) => {
  expect(turnOver(below)).toEqual(
    turnOver({ type: TerrainType.Clear, level: 0 }),
  );
});
