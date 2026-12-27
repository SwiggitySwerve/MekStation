/**
 * Exhaustive bounded exploration of version 4 (alternating) turns with the
 * repository's breadth-first checker over the production session commands.
 * Every command boundary is compared with a rebuild from serialized events,
 * and every event boundary inside a command is rebuilt and checked. The
 * mutation section alters production behaviour only inside an isolated
 * module registry, or corrupts what the test driver records; no source file
 * changes.
 */
import {
  GameEventType,
  GamePhase,
  GameSide as Side,
  MovementType as Move,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import {
  counterexample,
  expectProved,
  exploreMutatedModules,
  type Mutation,
  type OrderModule,
  type TimingModule,
} from './modelCheck.test-helpers';
import {
  exploreTurnModel,
  type ITurnModelBounds,
} from './sequencedTurnModel.test-helpers';

const BOTH_SIDES = [Side.Player, Side.Opponent];
const ALL_MOVES = [Move.Walk, Move.Run, Move.Jump, Move.Evade];

/** The audit's sixteen pass-only configurations (2 leads x 4 moves x SF). */
const AUDIT_CONTROL: ITurnModelBounds = {
  streetFighter: ['none', 'p'],
  turns: [
    {
      firstSides: BOTH_SIDES,
      moves: { p: ALL_MOVES, o: [Move.Walk] },
      fire: false,
      melee: [],
    },
  ],
  maxStates: 1_000,
  maxDepth: 20,
};

/** Turn 1 with shots and every melee kind in both physical windows. */
const WINDOWS: ITurnModelBounds = {
  streetFighter: ['none', 'p', 'both'],
  turns: [
    {
      firstSides: BOTH_SIDES,
      moves: { p: ALL_MOVES, o: [Move.Walk] },
      fire: true,
      melee: ['punch', 'kick', 'charge', 'dfa'],
    },
  ],
  maxStates: 10_000,
  maxDepth: 20,
};

/** Two turns: a charge or punch in turn 1, then a stationary turn 2. */
const NEXT_TURN: ITurnModelBounds = {
  streetFighter: ['none', 'p'],
  turns: [
    {
      firstSides: BOTH_SIDES,
      moves: { p: [Move.Walk, Move.Run], o: [Move.Walk] },
      fire: false,
      melee: ['punch', 'charge'],
    },
    {
      firstSides: BOTH_SIDES,
      moves: { p: null, o: null },
      fire: false,
      melee: ['punch'],
    },
  ],
  maxStates: 10_000,
  maxDepth: 40,
};

const CONTROL_SHAPES = {
  'none:walk': ['ordinary'],
  'none:evade': ['ordinary'],
  'none:run': ['early'],
  'none:jump': ['early'],
  'p:walk': ['early'],
  'p:run': ['early'],
  'p:jump': ['early'],
  'p:evade': ['early'],
};

/** A search's counterexample without the oracle's wording. */
function failure(result: Parameters<typeof counterexample>[0]) {
  const { message: _message, ...found } = counterexample(result);
  return found;
}

describe('version 4 turn model (bounded, exhaustive)', () => {
  it('reproduces the audit control: 16 pass-only configurations, 4 ordinary and 12 early', () => {
    const { result, coverage } = exploreTurnModel(AUDIT_CONTROL);
    expect(expectProved(result)).toEqual({
      proved: true,
      truncated: false,
      statesExplored: 174,
      transitionsExplored: 172,
      maxDepthReached: 14,
      terminalStatesFound: 16,
    });
    expect(coverage.terminalTurnPaths).toEqual({
      'initiative > movement > weapon_attack > physical_attack > heat': 4,
      'initiative > movement > physical_attack > weapon_attack > physical_attack > heat': 12,
    });
    expect(coverage.shapesByConfig).toEqual(CONTROL_SHAPES);
  });

  it('keeps scheduler, state and rebuilds consistent through shot declarations and both physical windows', () => {
    const { result, coverage } = exploreTurnModel(WINDOWS);
    expect(expectProved(result)).toEqual({
      proved: true,
      truncated: false,
      statesExplored: 4013,
      transitionsExplored: 4010,
      maxDepthReached: 17,
      terminalStatesFound: 864,
    });
    // Early iff a Street Fighter is seated or p moved with a charge or DFA.
    expect(coverage.shapesByConfig).toEqual({
      ...CONTROL_SHAPES,
      'both:walk': ['early'],
      'both:run': ['early'],
      'both:jump': ['early'],
      'both:evade': ['early'],
    });
    // Real declarations reached both windows and the resolution step.
    expect(coverage.meleeDeclared).toEqual({
      '1:early:charge': 64,
      '1:early:dfa': 64,
      '1:early:punch': 264,
      '1:early:kick': 264,
      '1:ordinary:punch': 252,
      '1:ordinary:kick': 252,
    });
    // A unit that declared a charge or Death From Above has its shot refused.
    expect(coverage.attacksDeclared).toBe(516);
    expect(coverage.physicalResolutions).toBe(1160);
  });

  it('resets initiative, slots and movement eligibility at the next turn', () => {
    const { result, coverage } = exploreTurnModel(NEXT_TURN);
    expect(expectProved(result)).toEqual({
      proved: true,
      truncated: false,
      statesExplored: 3150,
      transitionsExplored: 3148,
      maxDepthReached: 34,
      terminalStatesFound: 496,
    });
    // A turn-1 run keeps no charge right in turn 2: without a Street
    // Fighter, turn 2 is ordinary. A seated Street Fighter opens it again.
    expect(coverage.shapesByConfig).toEqual({
      'none:walk': ['ordinary > ordinary'],
      'none:run': ['early > ordinary'],
      'p:walk': ['early > early'],
      'p:run': ['early > early'],
    });
    // A turn-1 melee attacker declares again in turn 2.
    expect(coverage.meleeInConsecutiveTurns).toBe(280);
    expect(coverage.meleeDeclared).toEqual({
      '1:early:charge': 80,
      '1:early:punch': 96,
      '1:ordinary:punch': 408,
      '2:early:punch': 112,
      '2:ordinary:punch': 440,
    });
  });
});

/** Explores WINDOWS with one production module patched in isolation. */
const exploreMutatedWindows = (mutation: Mutation) =>
  exploreMutatedModules(mutation, () =>
    jest
      .requireActual<typeof import('./sequencedTurnModel.test-helpers')>(
        './sequencedTurnModel.test-helpers',
      )
      .exploreTurnModel(WINDOWS),
  );

describe('mutation demonstration', () => {
  it('kills a scheduler that lets the replying side act first', () => {
    const { result } = exploreMutatedWindows({
      order: (actual) => ({
        alternatingOrder: (leading, replying) =>
          actual.alternatingOrder(replying, leading),
      }),
    });
    expect(failure(result)).toEqual({
      reason: 'invariant-violation',
      violation: 'order-alternates-from-first-mover',
      trace: ['roll', 'choose:player', 'advance'],
    });
  });

  it('kills the planted loop from ordinary melee back to shooting', () => {
    // Every physical window reads as early, so ordinary melee leads back to
    // WeaponAttack. The audit's TLA-ts turn mutant planted the same edge.
    const { result } = exploreMutatedWindows({
      timing: () => ({
        isEarlyPhysical: (state: IGameState) =>
          !!state.sequencedTurns && state.phase === GamePhase.PhysicalAttack,
      }),
    });
    expect(failure(result)).toEqual({
      reason: 'invariant-violation',
      violation: 'turn-shape-is-version-4',
      trace: [
        'roll',
        'choose:player',
        'advance',
        'move:walk',
        'move:walk',
        'advance',
        'lock',
        'lock',
        'advance',
        'advance',
      ],
    });
  });

  it('kills an ordinary window that readmits an early attacker', () => {
    const forgetEarlyDeclarations = (actual: TimingModule) => ({
      participatesInPhysicalWindow: (
        session: Parameters<TimingModule['participatesInPhysicalWindow']>[0],
        unit: IUnitGameState,
        early: boolean,
      ) =>
        actual.participatesInPhysicalWindow(
          early
            ? session
            : {
                ...session,
                events: session.events.filter(
                  (e) => e.type !== GameEventType.PhysicalAttackDeclared,
                ),
              },
          unit,
          early,
        ),
    });
    const killed = exploreMutatedWindows({ timing: forgetEarlyDeclarations });
    expect(failure(killed.result)).toEqual({
      reason: 'invariant-violation',
      violation: 'melee-once-per-turn',
      trace: [
        'roll',
        'choose:player',
        'advance',
        'move:run',
        'move:walk',
        'advance',
        'melee:charge',
        'lock',
        'advance',
        'lock',
        'lock',
        'advance',
      ],
    });
  });

  it('kills state written outside the event log', () => {
    const { result } = exploreTurnModel(WINDOWS, {
      fault: 'state-written-outside-log',
    });
    expect(failure(result)).toMatchObject({
      reason: 'invariant-violation',
      violation: 'rebuild-equals-live-at-command-boundaries',
    });
  });

  it('kills an initiative order carried into the next turn', () => {
    const { result } = exploreTurnModel(NEXT_TURN, {
      fault: 'stale-first-mover-after-turn',
    });
    expect(failure(result)).toMatchObject({
      reason: 'transition-invariant-violation',
      violation: 'next-turn-reset',
    });
  });
});
