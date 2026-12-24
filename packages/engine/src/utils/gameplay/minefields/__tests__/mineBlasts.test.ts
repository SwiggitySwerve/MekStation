/** One mine blast for a player's battle and the simulator alike. */
import type { IGameEvent, IRepresentedMinefieldState } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { applyMovementMinefieldEffects } from '@/simulation/runner/phases/movementMines';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';

const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';

/** A battle stopped in the Movement phase with a field one hex ahead. */
function minedBattle(unit: string, minefield: IRepresentedMinefieldState) {
  const scout = catalogBattle(unit, 6);
  const start =
    scout.session.getSession().currentState.units[scout.attacker.id].position;
  const mined = { q: start.q, r: start.r - 1 };
  const battle = catalogBattle(unit, 6, undefined, [], {
    minefields: { [`${mined.q},${mined.r}`]: minefield },
  });
  const state = () => battle.session.getSession().currentState;
  while (state().phase !== GamePhase.Movement) battle.session.advancePhase();
  const walkIn = (dice: readonly number[]) => {
    const from = battle.session.getSession().events.length;
    battle.load(dice);
    battle.session.applyMovement(
      battle.attacker.id,
      mined,
      state().units[battle.attacker.id].facing,
      MovementType.Walk,
    );
    return battle.session.getSession().events.slice(from);
  };
  const simulateIn = (dice: readonly number[]) => {
    const queue = [...dice];
    const events: IGameEvent[] = [];
    const after = applyMovementMinefieldEffects({
      currentState: state(),
      events,
      gameId: battle.session.getSession().id,
      grid: battle.session.getGrid(),
      unitId: battle.attacker.id,
      steps: [
        {
          kind: 'forward',
          index: 0,
          from: state().units[battle.attacker.id].position,
          to: mined,
        },
      ],
      d6Roller: () => queue.shift() ?? 3,
    });
    return { events, after };
  };
  return { battle, mined, state, walkIn, simulateIn };
}

const crits = (events: readonly IGameEvent[]) =>
  events.filter((event) => event.type === GameEventType.CriticalHitResolved);

describe('a blast in the simulator', () => {
  it('rolls the critical hits a player battle rolls', () => {
    const field = { type: 'conventional', damagePerLeg: 10 } as const;
    // Detonation 12; the first leg's critical roll is 9, then slot 1.
    const dice = [6, 6, 5, 4, 1, 1];
    const played = minedBattle(LOCUST, field).walkIn(dice);
    const simulated = minedBattle(LOCUST, field).simulateIn(dice);

    expect(crits(played).length).toBeGreaterThan(0);
    expect(crits(simulated.events).map((event) => event.payload)).toEqual(
      crits(played).map((event) => event.payload),
    );
  });
});
