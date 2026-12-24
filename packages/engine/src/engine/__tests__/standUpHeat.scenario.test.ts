/**
 * Standing up costs one heat for each try, on top of the move's own heat
 * (MegaMek 48fcb2f64 MovePathHandler.java:3037-3047, TWRulesHeat.java:52).
 */
import { runHeatPhase } from '@/simulation/runner/phases/postCombatHeat';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  type IGameEvent,
  type IUnitGameState,
} from '@/types/gameplay';
import {
  createPSRResolvedEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { standUpTryHeat } from '@/utils/gameplay/movement/declaredHeat';
import { createStandingUpPSR } from '@/utils/gameplay/pilotingSkillRolls';

import { catalogBattle } from './catalogBattle';

const MARAUDER = 'battlemechs/3-succession-wars/standard/Marauder MAD-3R';

/** A Marauder on the ground at the start of its move. */
function proneMarauder() {
  const battle = catalogBattle(MARAUDER, 6);
  const { attacker, session } = battle;
  while (session.getState().phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  const live = session.getSession();
  session.appendEvent(
    createUnitFellEvent(
      live.id,
      live.events.length,
      live.currentState.turn,
      live.currentState.phase,
      attacker.id,
      0,
      Facing.North,
      0,
    ),
  );
  return battle;
}

/** Heat the unit's move made, once the heat phase has counted it. */
function movementHeat({
  attacker,
  session,
}: ReturnType<typeof proneMarauder>): number {
  const { turn } = session.getState();
  while (
    session.getState().turn === turn &&
    session.getState().phase !== GamePhase.End
  ) {
    session.advancePhase();
  }
  return session
    .getSession()
    .events.filter(
      (event) =>
        event.type === GameEventType.HeatGenerated &&
        event.turn === turn &&
        event.actorId === attacker.id,
    )
    .map((event) => event.payload as { source: string; amount: number })
    .filter(({ source }) => source === 'movement')
    .reduce((sum, { amount }) => sum + amount, 0);
}

function walkNorth(battle: ReturnType<typeof proneMarauder>) {
  const { attacker, session } = battle;
  const { position } = session.getState().units[attacker.id]!;
  const to = hexNeighbor(position, Facing.North);
  session.applyMovement(attacker.id, to, Facing.North, MovementType.Walk, [
    position,
    to,
  ]);
}

it('adds one heat for standing up as part of a walk', () => {
  const battle = proneMarauder();
  battle.load([6, 6]);
  walkNorth(battle);

  expect(movementHeat(battle)).toBe(2);
});

it('adds one heat for standing up on its own before the walk', () => {
  const battle = proneMarauder();
  battle.load([6, 6]);
  battle.session.attemptStandUp(battle.attacker.id);
  walkNorth(battle);

  expect(movementHeat(battle)).toBe(2);
});

const events = (...made: IGameEvent[]) => made;
const tried = (passed: boolean) => {
  const { reason, reasonCode } = createStandingUpPSR('m');
  return createPSRResolvedEvent({
    gameId: 'g',
    sequence: 0,
    turn: 1,
    phase: GamePhase.Movement,
    unitId: 'm',
    targetNumber: 5,
    passed,
    roll: passed ? 9 : 3,
    modifiers: 0,
    reason,
    reasonCode,
  });
};
const stood = (automatic?: string) =>
  createUnitStoodEvent('g', 1, 1, GamePhase.Movement, 'm', 9, 5, automatic);

it('counts every try, and a four-legged Mech that needs no roll', () => {
  expect(standUpTryHeat([], 'm')).toBe(0);
  expect(standUpTryHeat(events(tried(false), tried(true), stood()), 'm')).toBe(
    2,
  );
  expect(standUpTryHeat(events(stood('four legs')), 'm')).toBe(1);
  expect(standUpTryHeat(events(tried(true), stood()), 'other')).toBe(0);
});

it('adds it to the move in a simulated battle too', () => {
  const unit: IUnitGameState = {
    ...createMinimalUnitState('m', GameSide.Player, { q: 0, r: 0 }),
    movementThisTurn: MovementType.Walk,
    heatSinks: 0,
  };
  const { currentState } = proneMarauder().session.getSession();
  const heatAfter = (tries: IGameEvent[]) =>
    runHeatPhase({
      state: { ...currentState, gameId: 'g', turn: 1, units: { m: unit } },
      events: tries,
    }).units.m!.heat;

  expect(heatAfter([tried(false), tried(true), stood()])).toBe(
    heatAfter([]) + 2,
  );
});
