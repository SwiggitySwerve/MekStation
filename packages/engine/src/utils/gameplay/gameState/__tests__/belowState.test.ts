/** A unit in a tunnel, as every reader of the battle's units finds it. */
import type { IGameConfig, IGameEvent, IGameState } from '@/types/gameplay';

import { catalogBattle } from '@/engine/__tests__/catalogBattle';
import { calculateGameOutcome } from '@/lib/battle-session/GameOutcomeCalculator';
import { GameEventType, GamePhase, GameSide } from '@/types/gameplay';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';

import { lastSideStanding, sidesStanding } from '../../battleSides';
import { heaviestUnitIdForSide } from '../../morale/moraleShift';
import { evaluateCrippleVictory } from '../../objectives/crippleVictory';
import { evaluateRetreatVictory } from '../../objectives/retreatVictory';
import { unitsLeftTo, unitsPresent } from '../../transport/passengers';
import { applyEvent } from '../eventDispatch';
import { battleUnit, battleUnits } from '../reinforcementState';

const PLATOON = 'infantry/clan-foot-point-anti-mech-flamer';
const MECH = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const EXIT = { q: 0, r: -8 };

/** `attacker`, a platoon, in a tunnel; `friend` and `target` on the board. */
function inTunnel() {
  const { session } = catalogBattle(PLATOON, 1, MECH, [], { friend: MECH });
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
  const before = opened.currentState;
  const entrance = before.units['attacker']!.position;
  const untold = then(before, GameEventType.UnitWentBelow, {
    unitId: 'attacker',
    tunnelId: 'north',
    entrance,
  });
  const state = then(untold, GameEventType.TunnelExitChosen, {
    unitId: 'attacker',
    exit: EXIT,
    due: before.turn + 1,
  });
  return { before, state, untold, then, entrance };
}

it('is off the board and still a unit of the battle', () => {
  const { before, state } = inTunnel();
  expect(Object.keys(state.units).sort()).toEqual(['friend', 'target']);
  expect(unitsPresent(state)).not.toHaveProperty('attacker');
  expect(unitsLeftTo(state)).toHaveProperty('attacker');
  expect(battleUnit(state, 'attacker')).toBe(before.units['attacker']);
  expect(battleUnits(state)).toHaveProperty('attacker');
});

it('comes up as it went in, where the event says', () => {
  const { before, state, then } = inTunnel();
  const up = then(state, GameEventType.UnitCameUp, {
    unitId: 'attacker',
    position: EXIT,
    facing: 2,
    turn: state.turn,
  });
  expect(up).not.toHaveProperty('below');
  expect(up.units['attacker']).toEqual({
    ...before.units['attacker'],
    position: EXIT,
    facing: 2,
  });
  expect(up.units['attacker']).not.toHaveProperty('cameOffHost');
});

it('comes up the same for a reader who was told no exit', () => {
  const { state, untold, then } = inTunnel();
  expect(untold.below!['attacker']).not.toHaveProperty('comesUp');
  const play = (from: IGameState) => {
    const next = then(from, GameEventType.TurnStarted, {}, from.turn + 1);
    return then(next, GameEventType.UnitCameUp, {
      unitId: 'attacker',
      position: EXIT,
      facing: 2,
      turn: next.turn,
    });
  };
  expect(play(untold)).not.toHaveProperty('below');
  expect(play(untold).units).toEqual(play(state).units);
});

it('forgets an exit told only after the unit came up', () => {
  const { before, then } = inTunnel();
  expect(
    then(before, GameEventType.TunnelExitChosen, {
      unitId: 'attacker',
      exit: EXIT,
      due: 2,
    }),
  ).toBe(before);
});

it('is reached by a new turn, and stays below', () => {
  const { state, then } = inTunnel();
  const held = state.below!['attacker']!;
  const moved = {
    ...state,
    below: {
      attacker: { ...held, unit: { ...held.unit, hexesMovedThisTurn: 3 } },
    },
  };
  const next = then(moved, GameEventType.TurnStarted, {}, state.turn + 1);
  expect(next.below!['attacker']).toMatchObject({ comesUp: held.comesUp });
  expect(next.below!['attacker']!.unit.hexesMovedThisTurn).toBe(0);
  expect(next.units).not.toHaveProperty('attacker');
});

it('keeps its side in the battle', () => {
  const { state, then } = inTunnel();
  const lost = then(state, GameEventType.UnitDestroyed, {
    unitId: 'friend',
    cause: 'damage',
  });
  expect(sidesStanding(lost)).toEqual([GameSide.Player, GameSide.Opponent]);
  expect(lastSideStanding(lost)).toBeNull();
});

it('counts for morale, cripple victory and the units left at the end', () => {
  const { state } = inTunnel();
  const alone: IGameState = {
    ...state,
    units: { target: state.units['target']! },
  };
  expect(heaviestUnitIdForSide(alone, GameSide.Player)).toBe('attacker');
  expect(
    calculateGameOutcome({
      state: alone,
      events: [],
      config: { turnLimit: 0 } as IGameConfig,
      startedAt: '2027-01-01T00:00:00.000Z',
      endedAt: '2027-01-01T00:00:00.000Z',
    }),
  ).toMatchObject({ playerUnitsSurviving: 1, opponentUnitsSurviving: 1 });
  const { friend, target } = state.units;
  const judged: IGameState = {
    ...state,
    crippleVictory: { threshold: 100, crippledAtStart: [] },
    units: { friend: { ...friend!, pilotWounds: 4 }, target: target! },
  };
  expect(evaluateCrippleVictory(judged)).toBeNull();
  const { below: _below, ...without } = judged;
  expect(evaluateCrippleVictory(without as IGameState)).toMatchObject({
    winningSide: GameSide.Opponent,
  });
});

it('answers for itself when the enemy is to be driven off', () => {
  const { state } = inTunnel();
  const { friend, target } = state.units;
  const driven: IGameState = {
    ...state,
    retreatVictory: true,
    units: { friend: { ...friend!, isWithdrawing: true }, target: target! },
  };
  expect(evaluateRetreatVictory(driven)).toBeNull();
  const { below: _below, ...without } = driven;
  expect(evaluateRetreatVictory(without as IGameState)).toMatchObject({
    winningSide: GameSide.Opponent,
  });
});
