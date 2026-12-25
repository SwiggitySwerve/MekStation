import type { IGameEvent, IGameState } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { GameEventType, GamePhase } from '@/types/gameplay';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';

import { passengersOf } from '../../transport/passengers';
import { applyEvent } from '../eventDispatch';
import { battleUnit, battleUnits } from '../reinforcementState';

const APC = 'vehicles/Heavy Tracked APC';
const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';

/** A battle's state with `attacker`, a platoon, aboard `target`, its carrier. */
function aboard(): {
  readonly state: IGameState;
  readonly then: (
    state: IGameState,
    type: GameEventType,
    payload: object,
    turn?: number,
  ) => IGameState;
} {
  const { session } = catalogBattle(PLATOON, 1, APC);
  const opened = session.getSession();
  let sequence = opened.events.length;
  const then = (
    state: IGameState,
    type: GameEventType,
    payload: object,
    turn = state.turn,
  ) =>
    applyEvent(state, {
      ...createEventBase('g', sequence++, type, turn, GamePhase.Movement),
      payload,
    } as IGameEvent);
  const state = then(opened.currentState, GameEventType.UnitBoarded, {
    unitId: 'attacker',
    carrierId: 'target',
    room: 0,
    space: 2.5,
    turn: 1,
  });
  return { state, then };
}

describe('a unit aboard another', () => {
  it('is off the board and still a unit of the battle', () => {
    const { state } = aboard();
    expect(Object.keys(state.units)).toEqual(['target']);
    expect(passengersOf(state, 'target').map(({ unit }) => unit.id)).toEqual([
      'attacker',
    ]);
    expect(battleUnit(state, 'attacker')?.unitType).toBe('Infantry');
    expect(Object.keys(battleUnits(state)).sort()).toEqual([
      'attacker',
      'target',
    ]);
  });

  it('gets off where the event says and sits out that turn only', () => {
    const { state, then } = aboard();
    const off = then(state, GameEventType.UnitGotOff, {
      unitId: 'attacker',
      carrierId: 'target',
      position: { q: 3, r: -1 },
      facing: 2,
      turn: 1,
    });
    expect(off).not.toHaveProperty('passengers');
    expect(off.units.attacker).toMatchObject({
      position: { q: 3, r: -1 },
      facing: 2,
      cameOffHost: true,
    });
    const next = then(off, GameEventType.TurnStarted, {}, off.turn + 1);
    expect(next.units.attacker?.cameOffHost).toBeUndefined();
  });

  it('starts a new turn like a unit on the board', () => {
    const { state, then } = aboard();
    const held = state.passengers!.attacker!;
    const marked = {
      ...state,
      passengers: {
        attacker: { ...held, unit: { ...held.unit, hexesMovedThisTurn: 3 } },
      },
    };
    const next = then(marked, GameEventType.TurnStarted, {}, state.turn + 1);
    expect(next.passengers?.attacker?.unit.hexesMovedThisTurn).toBe(0);
    expect(next.units).not.toHaveProperty('attacker');
  });

  it('is found in the hex of its carrier once it is lost', () => {
    const { state, then } = aboard();
    const lost = then(state, GameEventType.UnitDestroyed, {
      unitId: 'attacker',
      cause: 'damage',
    });
    expect(lost).not.toHaveProperty('passengers');
    expect(lost.units.attacker).toMatchObject({
      destroyed: true,
      position: state.units.target!.position,
    });
  });
});
