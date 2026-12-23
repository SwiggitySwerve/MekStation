/**
 * @spec openspec/changes/version-battle-turn-sequence/specs/game-engine-orchestration/spec.md
 *
 * Exhaustive bounded exploration of version 4 turns in which shots and
 * punches really land. sequencedTurnModel.modelCheck.test.ts covers turn
 * shapes with two units that never take damage; here three adjacent units
 * (two Player, one Opponent) fire and punch under fixed dice, so destroyed
 * units and knocked-out pilots meet the scheduler in the next window and
 * the next turn, with surplus activations on the larger side. Every command
 * boundary and every event boundary is rebuilt from serialized events and
 * checked against an oracle that reads casualties from the log, and every
 * command is replayed on a session restored from the log.
 *
 * The mutation section changes production behaviour only inside an
 * isolated module registry; no source file changes.
 */
import {
  formatModelCheckFailure,
  type ModelCheckResult,
} from '@/test-utils/stateMachineModelChecker';
import {
  GamePhase as Phase,
  GameSide as Side,
  type IGameSession,
  type IUnitGameState,
} from '@/types/gameplay';

import type { ITurnModelState } from './sequencedTurnModel.invariants.test-helpers';

import {
  exploreCombatModel,
  openingKey,
  type CombatAction,
  type ICombatModelBounds,
  type ICombatModelOptions,
} from './sequencedCombatModel.test-helpers';

/** One turn: fire or pass, every volley profile, punch or pass. */
const ONE_TURN: ICombatModelBounds = {
  turns: [
    {
      move: 'walk',
      fire: true,
      melee: true,
      volleyDice: ['miss', 'hit', 'knockout'],
      meleeDice: ['hit', 'knockout'],
    },
  ],
  maxStates: 20_000,
  maxDepth: 30,
};

/** Casualties from a turn-1 volley, then a turn 2 of passes. */
const NEXT_TURN: ICombatModelBounds = {
  turns: [
    {
      move: 'walk',
      fire: true,
      melee: false,
      volleyDice: ['miss', 'hit', 'knockout'],
      meleeDice: [],
    },
    { move: 'stay', fire: false, melee: false, volleyDice: [], meleeDice: [] },
  ],
  maxStates: 10_000,
  maxDepth: 50,
};

/** Casualties every exploration must reach, or the bounds prove nothing. */
const REQUIRED_CASUALTIES = [
  'o:destroyed',
  'o:unconscious',
  'p2:destroyed',
  'p:destroyed',
];

type Result = ModelCheckResult<ITurnModelState, CombatAction>;
type Exploration = ReturnType<typeof exploreCombatModel>;

const P = Side.Player;
const O = Side.Opponent;
const MOVE = Phase.Movement;
const FIRE = Phase.WeaponAttack;
const MELEE = Phase.PhysicalAttack;

function formatAction(action: CombatAction): string {
  return Object.values(action).join(':');
}

function expectProved(result: Result) {
  if (!result.proved) {
    throw new Error(formatModelCheckFailure(result, formatAction));
  }
  return result;
}

function failure(result: Result) {
  if (result.proved || result.reason === 'truncated') {
    throw new Error(`expected a counterexample, got ${JSON.stringify(result)}`);
  }
  return {
    reason: result.reason,
    violation: result.violationName,
    message: result.message,
    trace: result.counterexample.map(formatAction),
  };
}

describe('version 4 turns with hits and casualties (bounded, exhaustive)', () => {
  it('keeps scheduler, casualty oracle and every replay boundary in step through shooting and melee', () => {
    const { result, coverage } = exploreCombatModel(ONE_TURN);
    expect(expectProved(result)).toMatchObject({
      statesExplored: 843,
      transitionsExplored: 842,
      terminalStatesFound: 268,
    });
    expect(coverage.terminals).toBe(result.terminalStatesFound);
    expect(coverage.casualties).toEqual(
      expect.arrayContaining(REQUIRED_CASUALTIES),
    );
    expect(coverage.casualtyPatterns.none).toBeGreaterThan(0);
    expect(coverage.openingOrders).toEqual(
      expect.arrayContaining([
        // Surplus: p2 acts after the Opponent runs out of units.
        openingKey(1, MOVE, P, ['p', 'o', 'p2']),
        openingKey(1, MOVE, O, ['o', 'p', 'p2']),
        openingKey(1, FIRE, P, ['p', 'o', 'p2']),
        openingKey(1, FIRE, O, ['o', 'p', 'p2']),
        openingKey(1, MELEE, P, ['p', 'o', 'p2']),
        // o destroyed: neither Player unit has an enemy left beside it.
        openingKey(1, MELEE, P, []),
        // p destroyed by the volley: no later melee slot.
        openingKey(1, MELEE, P, ['p2', 'o']),
        openingKey(1, MELEE, O, ['o', 'p2']),
        // p2 destroyed by the volley.
        openingKey(1, MELEE, P, ['p', 'o']),
        openingKey(1, MELEE, O, ['o', 'p']),
        // o knocked out: it loses its slot but can still be punched.
        openingKey(1, MELEE, P, ['p', 'p2']),
      ]),
    );
  }, 120_000);

  it('drops every casualty from the next turn and alternates the survivors from either first side', () => {
    const { result, coverage } = exploreCombatModel(NEXT_TURN);
    expect(expectProved(result)).toMatchObject({
      statesExplored: 2213,
      transitionsExplored: 2212,
      terminalStatesFound: 136,
    });
    expect(coverage.terminals).toBe(result.terminalStatesFound);
    expect(coverage.casualties).toEqual(
      expect.arrayContaining(REQUIRED_CASUALTIES),
    );
    expect(coverage.openingOrders).toEqual(
      expect.arrayContaining([
        openingKey(2, MOVE, P, ['p', 'o', 'p2']),
        openingKey(2, MOVE, O, ['o', 'p', 'p2']),
        // o out of action: the Player's units take consecutive slots,
        // whichever side was chosen to act first.
        openingKey(2, MOVE, P, ['p', 'p2']),
        openingKey(2, MOVE, O, ['p', 'p2']),
        openingKey(2, MOVE, P, ['p2', 'o']),
        openingKey(2, MOVE, O, ['o', 'p2']),
        openingKey(2, MOVE, P, ['p', 'o']),
        openingKey(2, MOVE, O, ['o', 'p']),
        // Both shooters destroyed each other in one volley.
        openingKey(2, MOVE, P, ['p2']),
        openingKey(2, FIRE, O, ['o', 'p2']),
        openingKey(2, MELEE, P, []),
        openingKey(2, MELEE, P, ['p', 'p2']),
      ]),
    );
  });
});

type TimingModule = typeof import('@/utils/gameplay/physicalTiming');
type OrderModule = typeof import('@/utils/gameplay/alternatingOrder');
type OperabilityModule = typeof import('@/utils/gameplay/unitOperability');
type Mutation =
  | { readonly order: (actual: OrderModule) => Partial<OrderModule> }
  | { readonly timing: (actual: TimingModule) => Partial<TimingModule> }
  | {
      readonly operability: (
        actual: OperabilityModule,
      ) => Partial<OperabilityModule>;
    };

/** Explores NEXT_TURN with one production module patched in isolation. */
function exploreMutated(
  mutation: Mutation,
  options: ICombatModelOptions = {},
): Exploration {
  let explored: Exploration | undefined;
  try {
    // Use literal module specifiers in jest.doMock so static mock-path guards
    // can inspect every mocked target without evaluating variables.
    jest.isolateModules(() => {
      if ('order' in mutation) {
        jest.doMock('@/utils/gameplay/alternatingOrder', () => {
          const actual = jest.requireActual<OrderModule>(
            '@/utils/gameplay/alternatingOrder',
          );
          return { ...actual, ...mutation.order(actual) };
        });
      } else if ('timing' in mutation) {
        jest.doMock('@/utils/gameplay/physicalTiming', () => {
          const actual = jest.requireActual<TimingModule>(
            '@/utils/gameplay/physicalTiming',
          );
          return { ...actual, ...mutation.timing(actual) };
        });
      } else {
        jest.doMock('@/utils/gameplay/unitOperability', () => {
          const actual = jest.requireActual<OperabilityModule>(
            '@/utils/gameplay/unitOperability',
          );
          return { ...actual, ...mutation.operability(actual) };
        });
      }
      const isolated = jest.requireActual<
        typeof import('./sequencedCombatModel.test-helpers')
      >('./sequencedCombatModel.test-helpers');
      explored = isolated.exploreCombatModel(NEXT_TURN, options);
    });
  } finally {
    if ('order' in mutation) {
      jest.dontMock('@/utils/gameplay/alternatingOrder');
    } else if ('timing' in mutation) {
      jest.dontMock('@/utils/gameplay/physicalTiming');
    } else {
      jest.dontMock('@/utils/gameplay/unitOperability');
    }
  }
  return explored!;
}

describe('mutation demonstration', () => {
  it('kills a scheduler that drops the surplus unit, which alternation alone misses', () => {
    const dropSurplus = (actual: OrderModule) => ({
      alternatingOrder: <T>(leading: readonly T[], replying: readonly T[]) =>
        actual
          .alternatingOrder(leading, replying)
          .slice(0, 2 * Math.min(leading.length, replying.length)),
    });
    expect(failure(exploreMutated({ order: dropSurplus }).result)).toEqual({
      reason: 'invariant-violation',
      violation: 'casualty-oracle',
      message: 'order p,o differs from the opening order p,o,p2',
      trace: ['roll', 'choose:player', 'advance'],
    });
    const weaker = exploreMutated(
      { order: dropSurplus },
      { omitCasualtyChecks: true },
    );
    expect(weaker.result.proved).toBe(true);
  });

  it('kills a melee window that treats a destroyed neighbour as an enemy on the field', () => {
    const ghostTargets = (actual: TimingModule) => ({
      participatesInPhysicalWindow: (
        session: IGameSession,
        unit: IUnitGameState,
        early: boolean,
      ) => {
        const units = Object.fromEntries(
          Object.entries(session.currentState.units).map(([id, u]) => [
            id,
            { ...u, destroyed: false },
          ]),
        );
        return actual.participatesInPhysicalWindow(
          { ...session, currentState: { ...session.currentState, units } },
          unit,
          early,
        );
      },
    });
    expect(failure(exploreMutated({ timing: ghostTargets }).result)).toEqual(
      expect.objectContaining({
        reason: 'invariant-violation',
        violation: 'casualty-oracle',
        message: 'order p,p2 differs from the opening order ',
      }),
    );
    const weaker = exploreMutated(
      { timing: ghostTargets },
      { omitCasualtyChecks: true },
    );
    expect(weaker.result.proved).toBe(true);
  });

  it('kills an activation rule that ignores a knocked-out pilot', () => {
    const ignoreKnockout = (actual: OperabilityModule) => ({
      isPhaseActivationEligible: ((unit: IUnitGameState | undefined) =>
        actual.isPhaseActivationEligible(
          unit && { ...unit, pilotConscious: true },
        )) as OperabilityModule['isPhaseActivationEligible'],
    });
    expect(
      failure(exploreMutated({ operability: ignoreKnockout }).result),
    ).toEqual(
      expect.objectContaining({
        reason: 'transition-invariant-violation',
        violation: 'every-event-prefix-rebuilds',
        message: expect.stringContaining('closed window still orders o'),
      }),
    );
    const weaker = exploreMutated(
      { operability: ignoreKnockout },
      { omitCasualtyChecks: true },
    );
    expect(weaker.result.proved).toBe(true);
  });
});
