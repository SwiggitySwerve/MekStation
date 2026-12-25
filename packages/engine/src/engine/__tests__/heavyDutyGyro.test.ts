/**
 * A heavy-duty gyro stands one hit more than a standard one. Its first hit
 * asks for no piloting roll and only adds 1 to later rolls, its second asks for
 * one at +3, and its third destroys it (MegaMek 48fcb2f64
 * TWRulesPSR.java:171-222, TWGameManager.java:22251-22322). The played battle
 * and the simulator must agree.
 */
import type {
  IGameEvent,
  IGameSession,
  IPSRResolvedPayload,
  IPSRTriggeredPayload,
} from '@/types/gameplay';

import { SeededRandom } from '@/simulation/core/SeededRandom';
import { applyRunnerExtremeGravity } from '@/simulation/runner/phases/movementExtremeGravity';
import { resolveRunnerStandUps } from '@/simulation/runner/phases/movementStandUp';
import { runStuckRecoveryRolls } from '@/simulation/runner/phases/movementStuckRecovery';
import { applyPhysicalCriticalHits } from '@/simulation/runner/phases/physicalAttackDamage';
import { runPSRPhase } from '@/simulation/runner/phases/postCombatPsr';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  PSRTrigger,
} from '@/types/gameplay';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { extremeGravityEvents } from '@/utils/gameplay/extremeGravityEvents';
import {
  createCriticalHitResolvedEvent,
  createPSRTriggeredEvent,
  createUnitStuckEvent,
} from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  resolveAttack,
  resolvePendingPSRs,
} from '@/utils/gameplay/gameSession';
import { appendPhysicalCriticalChecks } from '@/utils/gameplay/gameSessionPhysicalCriticals';
import { rollSessionStuckRecovery } from '@/utils/gameplay/gameSessionStuckRecovery';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { createDiceRoll } from '@/utils/gameplay/hitLocation';
import { forecastPsrTargetNumber } from '@/utils/gameplay/movement/movementCheckForecast';
import { createSkiddingPSR } from '@/utils/gameplay/pilotingSkillRolls';
import { projectRosterStandUpPsr } from '@/utils/gameplay/standUpRules';

import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import {
  buildWeaponAttackSession,
  makeMediumLaser,
  newEvents,
} from './attackSessionFixtures';
import { inputFor, plan, simulate } from './rangedAttackAgreementFixtures';

const TARGET = 'e1';
const HEAVY_DUTY = 'HEAVY_DUTY';
const laser = makeMediumLaser('laser');

/** The gyro fills slots 3 to 6 of the standard center torso. */
const EARLIER_HITS = [4, 5, 6, 3];

/** A weapon phase; the target's gyro lost `hits` slots the turn before. */
function battle(
  gyroType: string,
  hits: number,
  optionalRules: readonly string[] = [],
): IGameSession {
  return buildWeaponAttackSession({
    optionalRules,
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
      },
      {
        id: TARGET,
        side: GameSide.Opponent,
        position: { q: 0, r: -2 },
        facing: Facing.South,
        details: {
          gyroType,
          armorByLocation: { center_torso: 1 },
          structureByLocation: { center_torso: 31 },
        },
      },
    ],
    turn1Mutations: (session) =>
      EARLIER_HITS.slice(0, hits).reduce(
        (current, slotIndex) =>
          appendEvent(
            current,
            createCriticalHitResolvedEvent({
              gameId: current.id,
              sequence: current.events.length,
              turn: current.currentState.turn,
              phase: current.currentState.phase,
              unitId: TARGET,
              location: 'center_torso',
              slotIndex,
              componentType: 'gyro',
              componentName: 'Gyro',
              effect: 'Gyro hit',
              destroyed: true,
            }),
          ),
        session,
      ),
  });
}

/** The given dice, then ones: a 2 scores no further critical. */
function dice(values: readonly number[]): () => number {
  const queue = [...values];
  return () => queue.shift() ?? 1;
}

const HIT_CENTER_TORSO = [6, 6, 3, 4];
/** An 8 is one critical hit; 1 and 4 pick slot 3, the first of the gyro. */
const ONE_CRITICAL = [4, 4, 1, 4];

type Outcome = readonly [modifier: number, target: number | 'falls'] | 'none';

/** The roll the gyro hit asked for, and what it was rolled against. */
function outcome(events: readonly IGameEvent[]): Outcome {
  const triggered = events
    .filter(({ type }) => type === GameEventType.PSRTriggered)
    .map(({ payload }) => payload as IPSRTriggeredPayload)
    .filter(({ reasonCode }) => reasonCode === PSRTrigger.GyroHit);
  const resolved = events
    .filter(({ type }) => type === GameEventType.PSRResolved)
    .map(({ payload }) => payload as IPSRResolvedPayload);
  expect(resolved).toHaveLength(triggered.length);
  if (!triggered[0]) return 'none';
  const fell = events.some(({ type }) => type === GameEventType.UnitFell);
  if (resolved[0].automaticFailure) {
    expect(fell).toBe(true);
    return [triggered[0].additionalModifier, 'falls'];
  }
  return [triggered[0].additionalModifier, resolved[0].targetNumber];
}

function rollInBattle(session: IGameSession): IGameSession {
  return resolvePendingPSRs(session, () => createDiceRoll(6, 6));
}

function rollInSimulator(
  state: IGameSession['currentState'],
  before: readonly IGameEvent[],
): readonly IGameEvent[] {
  const events = [...before];
  runPSRPhase({
    state: { ...state, phase: GamePhase.End },
    events,
    gameId: 'game',
    random: new SeededRandom(3),
  });
  return events;
}

const paths: Readonly<
  Record<string, (start: IGameSession) => readonly IGameEvent[]>
> = {
  'a weapon hit in the battle': (start) => {
    const declared = applyInteractiveSessionAttack(inputFor(start, [laser]));
    const shot = newEvents(start, declared).find(
      ({ type }) => type === GameEventType.AttackDeclared,
    );
    if (!shot) throw new Error('No shot declared');
    // Each critical die is the first of a rolled pair.
    const d6 = dice([
      ...HIT_CENTER_TORSO,
      ...ONE_CRITICAL.flatMap((die) => [die, 1]),
    ]);
    const hit = resolveAttack(
      declared,
      shot,
      () => roll2d6(d6),
      d6,
      new Map([['p1', [laser]]]),
    );
    return newEvents(start, rollInBattle(hit));
  },
  'a weapon hit in the simulator': (start) => {
    const { events, state } = simulate(
      start,
      laser,
      plan(laser),
      dice([...HIT_CENTER_TORSO, ...ONE_CRITICAL]),
    );
    return rollInSimulator(state, events);
  },
  'a physical critical in the battle': (start) =>
    newEvents(
      start,
      rollInBattle(
        appendPhysicalCriticalChecks(start, {
          unitId: TARGET,
          sourceUnitId: 'p1',
          locations: ['center_torso'],
          d6Roller: dice(ONE_CRITICAL),
        }),
      ),
    ),
  'a physical critical in the simulator': (start) => {
    const events: IGameEvent[] = [];
    const state = applyPhysicalCriticalHits({
      state: start.currentState,
      events,
      gameId: start.id,
      unitId: TARGET,
      locations: ['center_torso'],
      d6Roller: dice(ONE_CRITICAL),
      sourceUnitId: 'p1',
    });
    return rollInSimulator(state, events);
  },
};

describe.each(Object.entries(paths))('the gyro after %s', (_name, play) => {
  // Piloting 5, plus what the damaged gyro adds to every roll, plus the hit's
  // own modifier.
  it.each<[string, string, number, Outcome]>([
    ['the first hit on a heavy-duty gyro', HEAVY_DUTY, 0, 'none'],
    ['the second hit on a heavy-duty gyro', HEAVY_DUTY, 1, [3, 11]],
    ['the third hit on a heavy-duty gyro', HEAVY_DUTY, 2, [3, 'falls']],
    ['the first hit on a standard gyro', 'STANDARD', 0, [3, 11]],
    ['the second hit on a standard gyro', 'STANDARD', 1, [6, 'falls']],
  ])('%s', (_hit, gyroType, earlierHits, expected) => {
    expect(outcome(play(battle(gyroType, earlierHits)))).toEqual(expected);
  });
});

describe('a later roll with a damaged gyro', () => {
  const withRollOwed = (gyroType: string, hits: number) => {
    const session = battle(gyroType, hits);
    return appendEvent(
      session,
      createPSRTriggeredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        phase: session.currentState.phase,
        unitId: TARGET,
        reason: '20+ damage this phase',
        additionalModifier: 0,
        triggerSource: PSRTrigger.PhaseDamage20Plus,
        reasonCode: PSRTrigger.PhaseDamage20Plus,
      }),
    );
  };
  const target = (events: readonly IGameEvent[]) => {
    const payload = events.find(
      ({ type }) => type === GameEventType.PSRResolved,
    )?.payload as IPSRResolvedPayload;
    return payload.automaticFailure ? 'falls' : payload.targetNumber;
  };

  it.each<[string, number, number | 'falls']>([
    [HEAVY_DUTY, 1, 6],
    [HEAVY_DUTY, 2, 8],
    [HEAVY_DUTY, 3, 'falls'],
    ['STANDARD', 1, 8],
    ['STANDARD', 2, 'falls'],
  ])('%s gyro, %i hits: %s', (gyroType, hits, expected) => {
    const owed = withRollOwed(gyroType, hits);
    expect(target(newEvents(owed, rollInBattle(owed)))).toBe(expected);
    expect(target(rollInSimulator(owed.currentState, []))).toBe(expected);
  });
});

/**
 * Under playtest 3 the fourth hit destroys a heavy-duty gyro, not the third, and
 * each hit before it adds 1 to every
 * roll (MegaMek 48fcb2f64 CoreRulesPSR.java:240-264). Every place that rolls or
 * forecasts must know the rule is on.
 */
describe('a roll with a damaged heavy-duty gyro under playtest 3', () => {
  const board = createHexGrid({ radius: 8 });
  const walk = { walkMP: 4, runMP: 6, jumpMP: 0 };
  const skid = createSkiddingPSR(TARGET, 0, 0);
  const check = { psr: skid, damage: 1 };
  const six = () => 6;
  const roster = (session: IGameSession) =>
    session.units.find(({ id }) => id === TARGET)!;

  /** What the first roll was made against; undefined when it cannot pass. */
  const rolled = (events: readonly IGameEvent[]) => {
    const payload = events.find(
      ({ type }) => type === GameEventType.PSRResolved,
    )?.payload as IPSRResolvedPayload;
    return payload.passed ? payload.targetNumber : undefined;
  };
  const inSimulator = (
    { config, currentState, id }: IGameSession,
    run: (
      state: IGameSession['currentState'],
      context: {
        readonly events: IGameEvent[];
        readonly gameId: string;
        readonly grid: typeof board;
        readonly unitId: string;
        readonly d6Roller: () => number;
        readonly optionalRules: readonly string[] | undefined;
      },
    ) => unknown,
  ) => {
    const events: IGameEvent[] = [];
    const { optionalRules } = config;
    run(currentState, {
      events,
      gameId: id,
      grid: board,
      unitId: TARGET,
      d6Roller: six,
      optionalRules,
    });
    return rolled(events);
  };
  const withUnit = (
    state: IGameSession['currentState'],
    change: Partial<IGameSession['currentState']['units'][string]>,
  ) => ({
    ...state,
    units: { ...state.units, [TARGET]: { ...state.units[TARGET]!, ...change } },
  });
  const stuck = (session: IGameSession) =>
    appendEvent(
      session,
      createUnitStuckEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        session.currentState.phase,
        TARGET,
      ),
    );

  const checks: Readonly<
    Record<string, (session: IGameSession) => number | undefined>
  > = {
    'the forecast of a movement check': (session) =>
      forecastPsrTargetNumber(skid, {
        state: session.currentState.units[TARGET]!,
        unit: roster(session),
        optionalRules: session.config.optionalRules,
        ground: null,
      }),
    'extreme gravity in the battle': (session) =>
      rolled(
        extremeGravityEvents(session, {
          unitId: TARGET,
          check,
          d6Roller: six,
          grid: board,
        }),
      ),
    'extreme gravity in the simulator': (session) =>
      inSimulator(session, (state, context) =>
        applyRunnerExtremeGravity(withUnit(state, { gravity: 2 }), context, {
          movementType: MovementType.Run,
          mpUsed: 9,
          capability: walk,
        }),
      ),
    'getting unstuck in the battle': (session) => {
      const start = stuck(session);
      return rolled(
        newEvents(start, rollSessionStuckRecovery(start, board, six)),
      );
    },
    'getting unstuck in the simulator': (session) =>
      inSimulator(session, (_state, context) =>
        runStuckRecoveryRolls({
          ...context,
          currentState: stuck(session).currentState,
        }),
      ),
    'standing up in the battle': (session) => {
      const { impossibleReason, targetNumber } = projectRosterStandUpPsr(
        { ...session.currentState.units[TARGET]!, prone: true },
        roster(session),
        walk,
        'normal',
        session.config.optionalRules,
        board,
      );
      return impossibleReason ? undefined : targetNumber;
    },
    'standing up in the simulator': (session) =>
      inSimulator(session, (state, context) =>
        resolveRunnerStandUps(
          { ...context, currentState: withUnit(state, { prone: true }) },
          walk,
        ),
      ),
  };

  it.each(Object.entries(checks))('%s', (_name, targetNumber) => {
    const after = (hits: number, rules: readonly string[]) =>
      targetNumber(battle(HEAVY_DUTY, hits, rules));
    const sound = after(0, ['playtest_3'])!;
    expect([1, 2, 3, 4].map((hits) => after(hits, ['playtest_3']))).toEqual([
      sound + 1,
      sound + 2,
      sound + 3,
      undefined,
    ]);
    expect([1, 2, 3].map((hits) => after(hits, []))).toEqual([
      sound + 1,
      sound + 3,
      undefined,
    ]);
  });
});
