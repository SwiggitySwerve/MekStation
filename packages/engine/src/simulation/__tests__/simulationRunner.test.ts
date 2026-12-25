import type { IAnomaly } from '@/types/simulation-viewer/IAnomaly';

import { catalogUnitById } from '@/__tests__/helpers/catalogUnits.test-helpers';
import { GameEventType, GameSide } from '@/types/gameplay';

import type { ISimulationConfig } from '../core/types';
import type { IDetectorConfig, ISimulationRunResult } from '../runner/types';
import type { IHydratedUnitData } from '../runner/UnitHydration';

import { HeatSuicideDetector } from '../detectors/HeatSuicideDetector';
import { KeyMomentDetector } from '../detectors/KeyMomentDetector';
import { LongGameDetector } from '../detectors/LongGameDetector';
import { NoProgressDetector } from '../detectors/NoProgressDetector';
import { PassiveUnitDetector } from '../detectors/PassiveUnitDetector';
import { StateCycleDetector } from '../detectors/StateCycleDetector';
import { InvariantRunner } from '../invariants/InvariantRunner';
import { BatchRunner } from '../runner/BatchRunner';
import { SimulationRunner } from '../runner/SimulationRunner';

/** The 2v2, ten-turn battle every test starts from. */
function createTestConfig(
  overrides: Partial<ISimulationConfig> = {},
): ISimulationConfig {
  return {
    seed: 12345,
    turnLimit: 10,
    unitCount: { player: 2, opponent: 2 },
    mapRadius: 5,
    ...overrides,
  };
}

/** Runs one battle under its config's own seed. */
function run(
  overrides: Partial<ISimulationConfig> = {},
  detectors?: IDetectorConfig,
): ISimulationRunResult {
  const config = createTestConfig(overrides);
  return new SimulationRunner(config.seed, undefined, detectors).run(config);
}

const ofType = (result: ISimulationRunResult, type: string) =>
  result.events.filter((event) => event.type === type);

const detectorViolations = (result: ISimulationRunResult) =>
  result.violations.filter((v) => v.invariant.startsWith('detector:'));

afterEach(() => jest.restoreAllMocks());

// The battle is seeded, so one run serves every read-only check on it.
describe('one battle with default detectors', () => {
  let result: ISimulationRunResult;

  beforeAll(() => {
    result = run();
  });

  it('returns the run summary', () => {
    expect(result.seed).toBe(12345);
    expect(result.turns).toBeGreaterThan(0);
    expect(result.turns).toBeLessThanOrEqual(10);
    expect(result.durationMs).toBeGreaterThanOrEqual(0);
    expect(['player', 'opponent', 'draw', null]).toContain(result.winner);
    expect(result.haltedByCriticalAnomaly).toBe(false);
  });

  it('records turn ends, movement and damage', () => {
    expect(ofType(result, 'turn_ended').length).toBeGreaterThan(0);
    expect(ofType(result, 'movement_declared').length).toBeGreaterThan(0);
    const damage = ofType(result, 'damage_applied');
    expect(damage.length).toBeGreaterThan(0);
    for (const event of damage) expect(event.actorId).toBeDefined();
  });

  it('numbers, identifies and dates every event', () => {
    const ids = new Set<string>();
    result.events.forEach((event, index) => {
      expect(event.gameId).toBe('sim-12345');
      expect(event.sequence).toBe(index);
      expect(typeof event.id).toBe('string');
      ids.add(event.id);
      expect(typeof event.timestamp).toBe('string');
      expect(Date.parse(event.timestamp)).not.toBeNaN();
    });
    expect(ids.size).toBe(result.events.length);
  });

  it('puts GameCreated on turn 0 and every other event on a played turn', () => {
    // Per `emit-game-created-from-runner`: the seed `GameCreated` event lives
    // at `turn: 0` (pre-turn-loop); every subsequent event lands in the
    // per-turn range [1, result.turns].
    for (const event of result.events) {
      if (event.type === GameEventType.GameCreated) {
        expect(event.turn).toBe(0);
        continue;
      }
      expect(event.turn).toBeGreaterThanOrEqual(1);
      expect(event.turn).toBeLessThanOrEqual(result.turns);
    }
  });

  it('describes its key moments', () => {
    expect(result.keyMoments.length).toBeGreaterThan(0);
    for (const moment of result.keyMoments) {
      expect(typeof moment.id).toBe('string');
      expect(typeof moment.type).toBe('string');
      expect([1, 2, 3]).toContain(moment.tier);
      expect(moment.turn).toBeGreaterThanOrEqual(1);
      expect(moment.turn).toBeLessThanOrEqual(result.turns);
      expect(typeof moment.description).toBe('string');
      expect(Array.isArray(moment.relatedUnitIds)).toBe(true);
      expect(typeof moment.timestamp).toBe('number');
    }
    const headShots = result.keyMoments.filter((m) => m.type === 'head-shot');
    expect(headShots.length).toBeGreaterThan(0);
    for (const moment of headShots) expect(moment.tier).toBe(2);
  });

  it('raises no anomaly in an ordinary battle', () => {
    expect(result.anomalies).toEqual([]);
    expect(result.violations).toEqual([]);
  });
});

describe('anomalies in the result', () => {
  it('reports a long game and copies it to the violations', () => {
    const result = run({}, { longGameTurns: 1 });

    expect(result.anomalies).toEqual([
      expect.objectContaining({
        id: expect.any(String),
        type: 'long-game',
        severity: 'info',
        battleId: expect.any(String),
        message: expect.any(String),
        timestamp: expect.any(Number),
      }),
    ]);
    expect(detectorViolations(result)).toEqual([
      {
        invariant: 'detector:long-game',
        severity: 'warning',
        message: result.anomalies[0].message,
        context: expect.objectContaining({
          anomalyId: result.anomalies[0].id,
        }),
      },
    ]);
  });

  it('repeats a seeded battle exactly', () => {
    const [first, second] = [1, 2].map(() =>
      run({ seed: 77777 }, { longGameTurns: 1 }),
    );
    expect(second.turns).toBe(first.turns);
    expect(second.winner).toBe(first.winner);
    expect(second.events.length).toBe(first.events.length);
    expect(second.keyMoments.length).toBe(first.keyMoments.length);
    expect(second.anomalies.length).toBe(first.anomalies.length);
    expect(second.haltedByCriticalAnomaly).toBe(first.haltedByCriticalAnomaly);
  });

  it('reports the wipe when a side loses its only unit', () => {
    const detect = jest.spyOn(KeyMomentDetector.prototype, 'detect');
    // A Locust without armor cannot live ten turns against an Atlas crewed by
    // the best pilot, whatever the seed.
    const atlas = catalogUnitById('atlas-as7-d');
    const locust = catalogUnitById('locust-lct-1v');
    const crew = { position: { q: 0, r: 0 }, piloting: 0 };
    const hydration = new Map<string, IHydratedUnitData>([
      [
        'player-1',
        {
          ...crew,
          runnerUnitId: 'player-1',
          side: GameSide.Player,
          fullUnit: atlas,
          gunnery: 0,
        },
      ],
      [
        'opponent-1',
        {
          ...crew,
          runnerUnitId: 'opponent-1',
          side: GameSide.Opponent,
          fullUnit: { ...locust, armor: {} },
          gunnery: 8,
        },
      ],
    ]);
    const config = createTestConfig({
      unitCount: { player: 1, opponent: 1 },
    });
    const result = new SimulationRunner(
      config.seed,
      undefined,
      undefined,
      undefined,
      undefined,
      hydration,
    ).run(config);
    expect(ofType(result, 'unit_destroyed').length).toBeGreaterThan(0);
    expect(result.keyMoments.map((moment) => moment.type)).toContain('wipe');

    // Overkill is measured from what each location had when the battle opened,
    // a 20-ton 'Mech's full structure, not from what the battle left of it.
    const [, { units }] = detect.mock.calls[0];
    const target = units.find((unit) => unit.id === 'opponent-1');
    expect(target?.initialStructure).toMatchObject({
      head: 3,
      center_torso: 6,
      left_torso: 5,
      right_torso: 5,
      left_arm: 3,
      right_arm: 3,
      left_leg: 4,
      right_leg: 4,
    });
  });
});

describe('detector thresholds', () => {
  // An ordinary battle gives the same result at any of these thresholds, so
  // the arguments themselves are checked.
  it.each([
    [{}, undefined, undefined, undefined, undefined, undefined],
    [
      {
        heatSuicideThreshold: 21,
        passiveUnitTurns: 22,
        noProgressTurns: 23,
        longGameTurns: 24,
        stateCycleLength: 25,
      },
      21,
      22,
      23,
      24,
      25,
    ],
  ])(
    'hands %j to the five detectors',
    (config, heat, passive, progress, long, cycle) => {
      const heatSuicide = jest.spyOn(HeatSuicideDetector.prototype, 'detect');
      const passiveUnit = jest.spyOn(PassiveUnitDetector.prototype, 'detect');
      const noProgress = jest.spyOn(NoProgressDetector.prototype, 'detect');
      const longGame = jest.spyOn(LongGameDetector.prototype, 'detect');
      const stateCycle = jest.spyOn(StateCycleDetector.prototype, 'detect');

      run({ turnLimit: 1 }, config);

      expect(heatSuicide.mock.calls.map((call) => call[2])).toEqual([heat]);
      expect(passiveUnit.mock.calls.map((call) => call[2])).toEqual([passive]);
      expect(noProgress.mock.calls.map((call) => call[2])).toEqual([progress]);
      expect(longGame.mock.calls.map((call) => call[1])).toEqual([long]);
      expect(stateCycle.mock.calls.map((call) => call[2])).toEqual([cycle]);
    },
  );
});

describe('critical anomaly halt', () => {
  // No seed below 100 produces a real state cycle, so the detector reports one.
  const cycle = (severity: IAnomaly['severity']) =>
    jest.spyOn(StateCycleDetector.prototype, 'detect').mockReturnValue([
      {
        id: 'cycle-1',
        type: 'state-cycle',
        severity,
        battleId: 'sim-12345',
        turn: 1,
        unitId: null,
        message: 'planted cycle',
        timestamp: 0,
      } as IAnomaly,
    ]);

  it('stops after the turn that raised a critical anomaly', () => {
    cycle('critical');
    const result = run({}, { haltOnCritical: true });
    expect(result.haltedByCriticalAnomaly).toBe(true);
    expect(ofType(result, 'turn_ended')).toHaveLength(1);
    expect(result.anomalies.map((anomaly) => anomaly.type)).toEqual([
      'state-cycle',
    ]);
    expect(detectorViolations(result)).toEqual([
      expect.objectContaining({
        invariant: 'detector:state-cycle',
        severity: 'critical',
      }),
    ]);
  });

  it.each([
    ['haltOnCritical is off', 'critical', { haltOnCritical: false }],
    ['haltOnCritical is not set', 'critical', {}],
    ['the anomaly is only a warning', 'warning', { haltOnCritical: true }],
  ] as const)('plays on when %s', (_reason, severity, config) => {
    cycle(severity);
    const result = run({ turnLimit: 2 }, config);
    expect(result.haltedByCriticalAnomaly).toBe(false);
    expect(ofType(result, 'turn_ended')).toHaveLength(2);
  });
});

describe('BatchRunner', () => {
  it('runs the count with incrementing seeds and reports progress', () => {
    const progress: [number, number][] = [];
    const results = new BatchRunner().runBatch(
      3,
      createTestConfig({ seed: 1000 }),
      (current, total) => progress.push([current, total]),
    );

    expect(results.map((result) => result.seed)).toEqual([1000, 1001, 1002]);
    expect(progress).toEqual([
      [1, 3],
      [2, 3],
      [3, 3],
    ]);
    // Each result is the battle its own seed gives.
    expect(results[1].events.length).toBe(run({ seed: 1001 }).events.length);
  });

  it('runs nothing for a count of 0', () => {
    expect(new BatchRunner().runBatch(0, createTestConfig())).toEqual([]);
  });

  describe('invariant runner threading (audit 2026-06-09 E-7)', () => {
    /**
     * An InvariantRunner whose single invariant fires on EVERY state check.
     * Threading it through runBatch proves the injected runner executes inside
     * each per-run SimulationRunner — the wiring the preset CLI relies on for
     * its violation exit gate (`totalViolations > 0 ? 1 : 0`).
     */
    function createAlwaysFiringRunner(): InvariantRunner {
      const runner = new InvariantRunner();
      runner.register({
        name: 'always_fires',
        description: 'Injected violation fixture — fires on every check',
        severity: 'critical',
        check: () => [
          {
            invariant: 'always_fires',
            severity: 'critical' as const,
            message: 'injected violation fixture',
            context: {},
          },
        ],
      });
      return runner;
    }

    it('threads an injected invariant runner into every run and surfaces violations', () => {
      const results = new BatchRunner().runBatch(
        2,
        createTestConfig({ turnLimit: 3 }),
        undefined,
        createAlwaysFiringRunner(),
      );

      expect(results).toHaveLength(2);
      for (const result of results)
        expect(result.violations.map((v) => v.invariant)).toContain(
          'always_fires',
        );
    });

    it('omitting the invariant runner preserves legacy behavior (zero violations)', () => {
      // The contrast case that keeps the threading test above non-vacuous: a
      // default EMPTY InvariantRunner runs no checks. Detector anomalies become
      // `detector:*` violations independently, so they are left out.
      const results = new BatchRunner().runBatch(
        2,
        createTestConfig({ turnLimit: 3 }),
      );
      for (const result of results)
        expect(result.violations).toEqual(detectorViolations(result));
    });
  });
});
