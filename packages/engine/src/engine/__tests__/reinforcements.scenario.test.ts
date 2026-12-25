/**
 * Reinforcements in a battle of two computer sides: off the board until their
 * turn, then in the fight, and the log replays to the same state
 * (`utils/gameplay/reinforcements.ts`).
 */
import type { IGameState } from '@/types/gameplay';

import { isGameEnded } from '@/lib/battle-session/GameOutcomeCalculator';
import { GameEventType, GameSide } from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';

import { createLiveBattleEngine } from '../createLiveBattleEngine';
import { adapted, pilot } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

function battle(lone = ATLAS) {
  return createLiveBattleEngine({
    mapRadius: 6,
    turnLimit: 6,
    seed: 7,
  }).runToCompletion(
    [adapted(ATLAS, GameSide.Player, 'p1')],
    [
      adapted(lone, GameSide.Opponent, 'o1'),
      adapted(ATLAS, GameSide.Opponent, 'late'),
    ],
    [
      pilot('p1', GameSide.Player),
      pilot('o1', GameSide.Opponent),
      { ...pilot('late', GameSide.Opponent), arrivesOnTurn: 3 },
    ],
  );
}

describe('a reinforcement', () => {
  it('joins on its turn from its own edge, and acts from then on', () => {
    const { id, events, currentState } = battle();
    const at = (sequence: number): IGameState =>
      deriveState(id, events.slice(0, sequence + 1));
    const arrival = events.find(
      ({ type }) => type === GameEventType.UnitArrived,
    )!;

    expect(arrival.turn).toBe(3);
    const before = at(arrival.sequence - 1);
    expect(before.units).not.toHaveProperty('late');
    expect(before.reinforcements?.late.turn).toBe(3);
    const after = at(arrival.sequence);
    expect(after.units.late.position.r).toBeLessThanOrEqual(-4);
    expect(after.reinforcements).toBeUndefined();

    const orders = events.filter(
      ({ type, actorId }) =>
        actorId === 'late' && type === GameEventType.MovementDeclared,
    );
    expect(orders.map(({ turn }) => turn)[0]).toBe(3);

    const folded = deriveState(id, JSON.parse(JSON.stringify(events)));
    expect(folded).toEqual(currentState);
  });

  it('keeps its side in the battle until it has come', () => {
    const { id, events, config } = battle(LOCUST);
    const opening = deriveState(id, events.slice(0, 2));
    const wiped: IGameState = {
      ...opening,
      units: {
        ...opening.units,
        o1: { ...opening.units.o1, destroyed: true },
      },
    };
    expect(isGameEnded(wiped, config)).toBe(false);
    const { reinforcements: _none, ...alone } = wiped;
    expect(isGameEnded(alone, config)).toBe(true);
  });
});
