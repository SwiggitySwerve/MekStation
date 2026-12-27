import type { ISimulationConfig } from '../core/types';

import { SeededRandom } from '../core/SeededRandom';
import { STANDARD_LANCE } from '../generator/presets';
import {
  ScenarioGenerator,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
} from '../generator/ScenarioGenerator';
import { MetricsCollector } from '../metrics/MetricsCollector';
import { BatchRunner } from '../runner/BatchRunner';
import { SimulationRunner } from '../runner/SimulationRunner';
import {
  expectWithinPinnedBudget,
  readPositiveIntEnv,
} from './integration.fixtures.test-helpers';

// Without a pinned budget the profiled batch checks no time, so an ordinary run
// plays 10 games. The lanes that assert the budget set the count or play 100.
const PROFILE_GAME_COUNT = readPositiveIntEnv(
  'SIMULATION_PROFILE_GAME_COUNT',
  process.env.SIMULATION_PERF_ASSERTIONS === 'true' ? 100 : 10,
);
// Milliseconds for one STANDARD_LANCE run, 2250 by default. The CI lanes pin
// larger values, because shared runners are slower than a development machine.
const PROFILE_RUNNER_BUDGET_MS = readPositiveIntEnv(
  'SIMULATION_PROFILE_RUNNER_BUDGET_MS',
  2250,
);
// Milliseconds for the profiled batch, 1080000 by default so that a contended
// 100-game run fits. Each CI lane pins its own value.
const PROFILE_TIME_BUDGET_MS = readPositiveIntEnv(
  'SIMULATION_PROFILE_TIME_BUDGET_MS',
  1080000,
);

describe('Simulation System Integration', () => {
  describe('Edge Cases', () => {
    it('should handle metrics collection with no games', () => {
      const metricsCollector = new MetricsCollector();
      const aggregate = metricsCollector.getAggregate();

      expect(aggregate.totalGames).toBe(0);
      expect(aggregate.avgTurns).toBe(0);
      expect(aggregate.playerWinRate).toBe(0);
    });
  });

  describe('Performance Profiling', () => {
    it('should profile individual simulation components', () => {
      const seed = 12321;
      const config: ISimulationConfig = { ...STANDARD_LANCE, seed };

      // Profile scenario generation
      const generatorStart = process.hrtime.bigint();
      const generator = new ScenarioGenerator(
        createDefaultUnitWeights(),
        createDefaultTerrainWeights(),
      );
      const random = new SeededRandom(seed);
      generator.generate(config, random);
      const generatorEnd = process.hrtime.bigint();
      const generatorMs = Number(generatorEnd - generatorStart) / 1_000_000;

      // Profile simulation run
      const runnerStart = process.hrtime.bigint();
      const runner = new SimulationRunner(seed);
      const result = runner.run(config);
      const runnerEnd = process.hrtime.bigint();
      const runnerMs = Number(runnerEnd - runnerStart) / 1_000_000;

      // Profile metrics collection
      const metricsStart = process.hrtime.bigint();
      const metricsCollector = new MetricsCollector();
      metricsCollector.recordGame(result);
      metricsCollector.getAggregate();
      const metricsEnd = process.hrtime.bigint();
      const metricsMs = Number(metricsEnd - metricsStart) / 1_000_000;

      // All operations should be fast. These wall-clock profiling assertions
      // need enough room for shared runners and the stricter combat validation
      // path, while the batch wall-clock target below remains the
      // authoritative performance gate.
      expect(generatorMs).toBeLessThan(150);
      expectWithinPinnedBudget(
        'SIMULATION_PROFILE_RUNNER_BUDGET_MS',
        runnerMs,
        PROFILE_RUNNER_BUDGET_MS,
      );
      expect(metricsMs).toBeLessThan(30);
    });

    it(
      `should keep ${PROFILE_GAME_COUNT} games inside the contended profiling budget`,
      () => {
        const config: ISimulationConfig = { ...STANDARD_LANCE, seed: 10001 };
        const batchRunner = new BatchRunner();

        const startTime = Date.now();
        const results = batchRunner.runBatch(PROFILE_GAME_COUNT, config);
        const elapsed = Date.now() - startTime;

        expect(results).toHaveLength(PROFILE_GAME_COUNT);
        expectWithinPinnedBudget(
          'SIMULATION_PROFILE_TIME_BUDGET_MS',
          elapsed,
          PROFILE_TIME_BUDGET_MS,
        );
      },
      PROFILE_TIME_BUDGET_MS + 30000,
    );
  });
});
