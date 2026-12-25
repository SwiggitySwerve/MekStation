/**
 * Forced withdrawal and the Force Enemy Retreat victory condition, in a played
 * battle, an auto-resolved one and the simulator.
 */
import { createLiveBattleEngine } from '@/engine/createLiveBattleEngine';
import { calculateGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';
import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import {
  GameEventType,
  GameSide,
  type IGameEndedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { FORCED_WITHDRAWAL } from '@/utils/gameplay/morale';
import { battleGoal } from '@/utils/gameplay/objectives/crippleVictory';
import { RETREAT_VICTORY_TOKEN } from '@/utils/gameplay/objectives/retreatCondition';
import { evaluateRetreatVictory } from '@/utils/gameplay/objectives/retreatVictory';

import { adapted, catalogBattle, pilot } from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

const count = (events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).length;

/** The Atlas blows a side torso off the Locust; the turn plays out. */
function crippleLocust(
  optionalRules: readonly string[],
  victoryConditions?: readonly string[],
) {
  const battle = catalogBattle(ATLAS, 3, LOCUST, optionalRules, {
    victoryConditions,
    foe: LOCUST,
  });
  const cannon = battle.attacker.weapons.find((w) => /ac-20/.test(w.id));
  if (!cannon) throw new Error('No autocannon');
  // 12 to hit, then 6 on the front table: the right torso.
  battle.fire([cannon.id], [6, 6, 3, 3]);
  return battle;
}

describe('a crippled unit', () => {
  it('fights on without the rule', () => {
    const { events, currentState } = crippleLocust([]).session.getSession();
    expect(currentState.units.target.destroyedLocations).toContain(
      'right_torso',
    );
    expect(count(events, GameEventType.ForcedWithdrawalTriggered)).toBe(0);
  });

  it('is made to withdraw with it, live and from the log', () => {
    const { id, events, currentState } = crippleLocust([
      FORCED_WITHDRAWAL,
    ]).session.getSession();
    expect(currentState.units.target).toMatchObject({
      isWithdrawing: true,
      retreatTargetEdge: expect.any(String),
    });
    expect(currentState.units.foe.isWithdrawing).toBeFalsy();
    const folded = deriveState(id, JSON.parse(JSON.stringify(events)));
    expect(folded.units.target.isWithdrawing).toBe(true);
  });
});

describe('Force Enemy Retreat', () => {
  it('waits for the last enemy, then gives the battle to the other side', () => {
    const { session } = crippleLocust([], [RETREAT_VICTORY_TOKEN]);
    const { currentState, config, events } = session.getSession();
    expect(currentState.units.target.isWithdrawing).toBe(true);
    expect(evaluateRetreatVictory(currentState)).toBeNull();
    expect(battleGoal(currentState, 0).label).toBe('Force Retreat');

    session.declareWithdrawal('foe', 'north');
    const state = session.getSession().currentState;
    expect(evaluateRetreatVictory(state)?.winningSide).toBe(GameSide.Player);
    expect(
      calculateGameOutcome({
        state,
        events,
        config,
        startedAt: '3025-01-01T00:00:00.000Z',
        endedAt: '3025-01-01T00:10:00.000Z',
      }).description,
    ).toBe('Victory! The enemy force was made to withdraw.');
  });

  it('is lost by a player whose whole force withdraws', () => {
    const { session } = catalogBattle(ATLAS, 3, LOCUST, [], {
      victoryConditions: [RETREAT_VICTORY_TOKEN],
    });
    session.declareWithdrawal('attacker', 'south');
    expect(
      evaluateRetreatVictory(session.getSession().currentState)?.winningSide,
    ).toBe(GameSide.Opponent);
  });

  it('decides nothing in a battle recorded before it worked', () => {
    const { session } = catalogBattle(ATLAS, 3, LOCUST, [], {
      victoryConditions: ['retreat'],
    });
    session.declareWithdrawal('attacker', 'south');
    expect(
      evaluateRetreatVictory(session.getSession().currentState),
    ).toBeNull();
  });
});

function autoResolved(
  seed: number,
  optionalRules: readonly string[],
  victoryConditions?: readonly string[],
) {
  return createLiveBattleEngine({
    seed,
    mapRadius: 9,
    turnLimit: 40,
    optionalRules,
    victoryConditions,
  }).runToCompletion(
    ['a', 'b'].map((id) => adapted(ATLAS, GameSide.Player, id)),
    ['c', 'd'].map((id) => adapted(LOCUST, GameSide.Opponent, id)),
    [
      ...['a', 'b'].map((id) => pilot(id, GameSide.Player)),
      ...['c', 'd'].map((id) => pilot(id, GameSide.Opponent)),
    ],
  );
}

const SEEDS = [1, 2, 3, 4, 5, 6];

describe('an auto-resolved battle', () => {
  it('makes units withdraw and ends when a whole side does', () => {
    const battles = SEEDS.map((seed) =>
      autoResolved(seed, [], [RETREAT_VICTORY_TOKEN]),
    );
    const decided = battles.filter(
      ({ currentState }) => currentState.result?.reason === 'objective',
    );
    expect(decided.length).toBeGreaterThan(0);
    for (const { events } of decided)
      expect(
        count(events, GameEventType.ForcedWithdrawalTriggered) +
          count(events, GameEventType.RetreatTriggered),
      ).toBeGreaterThan(0);
  });

  it('makes nobody withdraw without the rule', () => {
    for (const { events } of SEEDS.map((seed) => autoResolved(seed, [])))
      expect(count(events, GameEventType.ForcedWithdrawalTriggered)).toBe(0);
  });
});

describe('the simulator', () => {
  const run = (seed: number, forceRetreat: boolean, rules: string[]) =>
    new SimulationRunner(seed).run({
      seed,
      turnLimit: 60,
      unitCount: { player: 3, opponent: 3 },
      mapRadius: 7,
      optionalRules: rules,
      forceRetreat,
    }).events;

  // `some` stops at the first battle that shows it. Units are also destroyed
  // in the battles of seeds 2 and 4, so those two come first.
  const LOSSES_FIRST = [2, 4, 1, 3, 5, 6];

  it('takes withdrawing units off the map', () => {
    const seen = new Set<GameEventType>();
    const shown = LOSSES_FIRST.some((seed) => {
      run(seed, false, [FORCED_WITHDRAWAL]).forEach(({ type }) =>
        seen.add(type),
      );
      return (
        seen.has(GameEventType.ForcedWithdrawalTriggered) &&
        seen.has(GameEventType.UnitRetreated)
      );
    });
    expect(shown).toBe(true);
  });

  it('ends a battle when a whole side withdraws', () => {
    const ended = LOSSES_FIRST.some(
      (seed) =>
        (run(seed, true, []).at(-1)?.payload as IGameEndedPayload).reason ===
        'objective',
    );
    expect(ended).toBe(true);
  });
});
