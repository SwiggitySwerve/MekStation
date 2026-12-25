/**
 * Standing up costs one heat for each try, on top of the move's own heat
 * (MegaMek 48fcb2f64 MovePathHandler.java:3037-3047, TWRulesHeat.java:52).
 * Getting up from hull-down is such a try (Entity.java:9074-9110). An
 * IndustrialMech on a combustion or fuel cell engine pays nothing.
 */
import { SeededRandom } from '@/simulation/core/SeededRandom';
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
  createMovementDeclaredEvent,
  createPSRResolvedEvent,
  createUnitFellEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { standUpTryHeat } from '@/utils/gameplay/movement/declaredHeat';
import { createStandingUpPSR } from '@/utils/gameplay/pilotingSkillRolls';

import { catalogBattle } from './catalogBattle';

const MARAUDER = 'battlemechs/3-succession-wars/standard/Marauder MAD-3R';

/** A catalog 'Mech at the start of its move. */
function mover(file = MARAUDER) {
  const battle = catalogBattle(file, 6);
  const { session } = battle;
  while (session.getState().phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  return battle;
}

/** A 'Mech on the ground at the start of its move. */
function proneMech(file = MARAUDER) {
  const battle = mover(file);
  const { attacker, session } = battle;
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

/**
 * Heat the unit's move made, once the heat phase has counted it. The unit's
 * running total must rise by as much.
 */
function movementHeat({ attacker, session }: ReturnType<typeof mover>): number {
  const { turn } = session.getState();
  while (
    session.getState().turn === turn &&
    session.getState().phase !== GamePhase.End
  ) {
    session.advancePhase();
  }
  const heats = session
    .getSession()
    .events.filter(
      ({ actorId, type }) =>
        actorId === attacker.id &&
        (type === GameEventType.HeatGenerated ||
          type === GameEventType.HeatDissipated),
    )
    .map((event) => ({
      turn: event.turn,
      ...(event.payload as {
        source: string;
        amount: number;
        newTotal: number;
      }),
    }));
  const before = heats.findLast((heat) => heat.turn < turn)?.newTotal ?? 0;
  const counted = heats.filter(
    (heat) => heat.turn === turn && heat.source === 'movement',
  );
  const made = counted.reduce((sum, { amount }) => sum + amount, 0);
  expect(counted.at(-1)?.newTotal).toBe(before + made);
  return made;
}

function walkNorth(battle: ReturnType<typeof mover>) {
  const { attacker, session } = battle;
  const { position } = session.getState().units[attacker.id]!;
  const to = hexNeighbor(position, Facing.North);
  session.applyMovement(attacker.id, to, Facing.North, MovementType.Walk, [
    position,
    to,
  ]);
}

it('adds one heat for standing up as part of a walk', () => {
  const battle = proneMech();
  battle.load([6, 6]);
  walkNorth(battle);

  expect(movementHeat(battle)).toBe(2);
});

it('adds one heat for standing up on its own before the walk', () => {
  const battle = proneMech();
  battle.load([6, 6]);
  battle.session.attemptStandUp(battle.attacker.id);
  walkNorth(battle);

  expect(movementHeat(battle)).toBe(2);
});

/** Goes hull-down, then plays on to its next move. */
function hullDownMarauder() {
  const battle = mover();
  const { attacker, session } = battle;
  const { position, facing } = session.getState().units[attacker.id]!;
  session.applyMovement(
    attacker.id,
    position,
    facing,
    MovementType.Walk,
    undefined,
    undefined,
    { hullDownEntryAttempt: true },
  );
  expect(session.getState().units[attacker.id]!.hullDown).toBe(true);
  const { turn } = session.getState();
  while (
    session.getState().turn === turn ||
    session.getState().phase !== GamePhase.Movement
  ) {
    session.advancePhase();
  }
  return battle;
}

it('adds one heat for getting up from hull-down to move', () => {
  const battle = hullDownMarauder();
  battle.load([6, 6]);
  walkNorth(battle);

  expect(movementHeat(battle)).toBe(2);
});

it.each([
  ['combustion', 'battlemechs/1-age-of-war/standard/Lumberjack LM1-A', 1],
  ['fuel cell', 'battlemechs/1-age-of-war/advanced/DemolitionMech WI-DM', 1],
  ['fusion', 'battlemechs/1-age-of-war/advanced/Quasit QUA-51T MilitiaMech', 2],
])('charges a %s IndustrialMech %s for stand and walk', (_, file, heat) => {
  const battle = proneMech(file);
  battle.load([6, 6]);
  walkNorth(battle);

  expect(movementHeat(battle)).toBe(heat);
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

const mech = createMinimalUnitState('m', GameSide.Player, { q: 0, r: 0 });
const walkedOutOfHullDown = () =>
  createMovementDeclaredEvent(
    'g',
    2,
    1,
    'm',
    { q: 0, r: 0 },
    { q: 0, r: -1 },
    Facing.North,
    MovementType.Walk,
    3,
    1,
    undefined,
    { hullDownExitAttempt: true },
  );

it('counts an exit from hull-down for a Mech, not for a tank', () => {
  const exit = events(walkedOutOfHullDown());
  expect(standUpTryHeat(exit, mech)).toBe(1);
  expect(standUpTryHeat(exit, { ...mech, standsWithoutHeat: true })).toBe(0);
  expect(
    standUpTryHeat(exit, {
      ...mech,
      combatState: { kind: 'vehicle' } as IUnitGameState['combatState'],
    }),
  ).toBe(0);
});

it('counts every try, and a four-legged Mech that needs no roll', () => {
  expect(standUpTryHeat([], mech)).toBe(0);
  expect(standUpTryHeat(events(tried(false), tried(true), stood()), mech)).toBe(
    2,
  );
  expect(standUpTryHeat(events(stood('four legs')), mech)).toBe(1);
  expect(
    standUpTryHeat(events(tried(true), stood()), { ...mech, id: 'other' }),
  ).toBe(0);
});

it('adds it to the move in a simulated battle too', () => {
  const unit: IUnitGameState = {
    ...createMinimalUnitState('m', GameSide.Player, { q: 0, r: 0 }),
    movementThisTurn: MovementType.Walk,
    heatSinks: 0,
  };
  const { currentState } = proneMech().session.getSession();
  const heatAfter = (tries: IGameEvent[]) =>
    runHeatPhase({
      state: { ...currentState, gameId: 'g', turn: 1, units: { m: unit } },
      events: tries,
      gameId: 'g',
      random: new SeededRandom(1),
    }).units.m!.heat;

  expect(heatAfter([tried(false), tried(true), stood()])).toBe(
    heatAfter([]) + 2,
  );
});
