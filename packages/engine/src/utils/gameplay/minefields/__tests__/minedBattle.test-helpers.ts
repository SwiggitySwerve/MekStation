/** A battle stopped in the Movement phase with a mine field one hex ahead. */
import type {
  IGameEvent,
  IRepresentedMinefieldState,
  IUnitGameState,
} from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { applyMovementMinefieldEffects } from '@/simulation/runner/phases/movementMines';
import { GamePhase, MovementType } from '@/types/gameplay';

export function minedBattle(
  unit: string,
  minefield: IRepresentedMinefieldState,
  {
    abilities,
    distance = 6,
  }: {
    readonly abilities?: readonly string[];
    /** How far off the enemy stands; at 1 it stands on the mines. */
    readonly distance?: number;
  } = {},
) {
  const scout = catalogBattle(unit, distance);
  const start =
    scout.session.getSession().currentState.units[scout.attacker.id].position;
  const mined = { q: start.q, r: start.r - 1 };
  const battle = catalogBattle(unit, distance, undefined, [], {
    minefields: { [`${mined.q},${mined.r}`]: minefield },
    ...(abilities && { abilities: { attacker: abilities } }),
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
  const simulateIn = (
    dice: readonly number[],
    changes: Partial<IUnitGameState> = {},
  ) => {
    const queue = [...dice];
    const events: IGameEvent[] = [];
    const after = applyMovementMinefieldEffects({
      currentState: {
        ...state(),
        units: {
          ...state().units,
          [battle.attacker.id]: {
            ...state().units[battle.attacker.id],
            ...changes,
          },
        },
      },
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
