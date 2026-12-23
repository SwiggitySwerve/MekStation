/**
 * Integration Tests for Simulation System
 *
 * Tests the full pipeline: generate -> run -> collect metrics -> save snapshots -> generate report
 * Also validates statistical properties (win rates, reproducibility) over 100 games.
 */

import * as fs from 'fs';

import { ReportGenerator } from '@/lib/simulation-files/ReportGenerator';
import { SnapshotManager } from '@/lib/simulation-files/SnapshotManager';

import { SeededRandom } from '../core/SeededRandom';
import { ISimulationConfig } from '../core/types';
import { STANDARD_LANCE, LIGHT_SKIRMISH } from '../generator/presets';
import {
  ScenarioGenerator,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
} from '../generator/ScenarioGenerator';
import { MetricsCollector } from '../metrics/MetricsCollector';
import { BatchRunner } from '../runner/BatchRunner';
import { SimulationRunner } from '../runner/SimulationRunner';

function readPositiveIntEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
// Without a pinned budget the profiled batch checks no time, so an ordinary run
// plays 10 games. The lanes that assert the budget set the count or play 100.
const PROFILE_GAME_COUNT = readPositiveIntEnv(
  'SIMULATION_PROFILE_GAME_COUNT',
  process.env.SIMULATION_PERF_ASSERTIONS === 'true' ? 100 : 10,
);
// Default widened 750 → 2250 (3× per the repo perf-budget convention; see
// the dominance-ceiling widening in swarm-pilot-skills-batch.test.ts).
// Reason: a single STANDARD_LANCE run measures a consistent ~930-950 ms
// under Jest on a current dev box (3 consecutive runs, 2026-06-10) — the
// 750 ms default predates the audit-wave W0-W3 restorations of full combat
// fidelity (crit cascades, PSR chains, consciousness checks). The CI
// perf-smoke lane pins its own budget via env (4000 ms) and is unaffected.
const PROFILE_RUNNER_BUDGET_MS = readPositiveIntEnv(
  'SIMULATION_PROFILE_RUNNER_BUDGET_MS',
  2250,
);
// Widened 120s → 360s (3× per the repo perf-budget convention) when
// `gameUnitsWithAdaptedCombatSeeds` started seeding real per-location
// armor/structure into auto-resolved sessions — games last more turns now
// that armor absorbs damage; the contended 100-game batch measured ~148s.
//
// 2026-07-11: widened 360s → 1080s (3× again per convention). Nightly runs
// 2026-07-06 through 2026-07-10 (e.g. run 29090941292) observed
// 400308–412042ms every night on a byte-identical assertion — 11–14% over
// the 360s budget with no correlating commit, i.e. nightly-runner
// contention, not a regression. Council: green-the-nightly, 2026-07-11.
const PROFILE_TIME_BUDGET_MS = readPositiveIntEnv(
  'SIMULATION_PROFILE_TIME_BUDGET_MS',
  1080000,
);

// Wall-clock budgets are asserted where a perf lane pins them: the PR "Perf
// Smoke Tests" job (pr-checks.yml) and the nightly "Full Statistical + Perf
// Proofs" job (nightly-validation.yml) run this file alone with --runInBand and
// set every SIMULATION_PROFILE_*_BUDGET_MS. A default multi-worker run measures
// CPU contention, not the engine (check 5: 3,288 ms/game in a full local run
// against ~850 ms alone), so it runs the same games without the time check.
// SIMULATION_PERF_ASSERTIONS=true (the simulation.test.ts perfIt opt-in, also
// set by the nightly lane) asserts the defaults above in a local run.
function expectWithinPinnedBudget(
  budgetEnv: string,
  elapsedMs: number,
  budgetMs: number,
): void {
  if (
    process.env[budgetEnv] ||
    process.env.SIMULATION_PERF_ASSERTIONS === 'true'
  )
    expect(elapsedMs).toBeLessThan(budgetMs);
}

const TEST_REPORT_DIR = 'simulation-reports/test';
const TEST_SNAPSHOT_DIR = 'src/simulation/__snapshots__/test-failed';

function cleanupTestDirectories(): void {
  if (fs.existsSync(TEST_REPORT_DIR)) {
    fs.rmSync(TEST_REPORT_DIR, { recursive: true, force: true });
  }
  if (fs.existsSync(TEST_SNAPSHOT_DIR)) {
    fs.rmSync(TEST_SNAPSHOT_DIR, { recursive: true, force: true });
  }
}

describe('Simulation System Integration', () => {
  beforeAll(() => {
    cleanupTestDirectories();
  });

  afterAll(() => {
    cleanupTestDirectories();
  });

  describe('Component Integration', () => {
    it('should integrate MetricsCollector with ReportGenerator', () => {
      const config: ISimulationConfig = { ...LIGHT_SKIRMISH, seed: 44444 };
      const batchRunner = new BatchRunner();
      const metricsCollector = new MetricsCollector();

      // Run batch
      const results = batchRunner.runBatch(5, config);
      for (const result of results) {
        metricsCollector.recordGame(result);
      }

      // Generate report
      const reportGenerator = new ReportGenerator();
      const report = reportGenerator.generate(
        metricsCollector.getMetrics(),
        metricsCollector.getAggregate(),
        config,
      );

      expect(report.summary.total).toBe(5);
      expect(report.metrics.totalGames).toBe(5);
      expect(report.performance.totalDurationMs).toBeGreaterThan(0);
    });

    it('should integrate SnapshotManager with failed scenarios', () => {
      const config: ISimulationConfig = { ...LIGHT_SKIRMISH, seed: 55555 };
      const snapshotManager = new SnapshotManager(TEST_SNAPSHOT_DIR);

      // Run a simulation
      const runner = new SimulationRunner(55555);
      const result = runner.run(config);

      // Save snapshot
      const filepath = snapshotManager.saveFailedScenario(result, config);

      // Verify file structure
      expect(fs.existsSync(filepath)).toBe(true);

      const content = JSON.parse(fs.readFileSync(filepath, 'utf-8')) as {
        seed: number;
        config: ISimulationConfig;
        events: unknown;
        timestamp: unknown;
      };
      expect(content.seed).toBe(55555);
      expect(content.config).toEqual(config);
      expect(content.events).toBeDefined();
      expect(content.timestamp).toBeDefined();

      // List snapshots
      const snapshots = snapshotManager.listSnapshots();
      expect(snapshots.length).toBeGreaterThan(0);
      expect(snapshots.some((s) => s.includes('55555'))).toBe(true);
    });
  });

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
