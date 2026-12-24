/**
 * The simulation pipeline cases that write a report or a snapshot: generate,
 * run, collect metrics, save, then read back. The rest of the pipeline cases
 * are in the engine's `integration.test.ts`.
 */

import * as fs from 'fs';
import * as path from 'path';

import type { ISimulationConfig } from '@/simulation/core/types';
import type { IPhysicalAttackResolvedPayload } from '@/types/gameplay';

import { ReportGenerator } from '@/lib/simulation-files/ReportGenerator';
import { SnapshotManager } from '@/lib/simulation-files/SnapshotManager';
import { createInvariantRunner } from '@/simulation/__tests__/integration.fixtures.test-helpers';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { STANDARD_LANCE, LIGHT_SKIRMISH } from '@/simulation/generator/presets';
import {
  ScenarioGenerator,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
} from '@/simulation/generator/ScenarioGenerator';
import { MetricsCollector } from '@/simulation/metrics/MetricsCollector';
import { BatchRunner } from '@/simulation/runner/BatchRunner';
import { SimulationRunner } from '@/simulation/runner/SimulationRunner';
import { GameEventType } from '@/types/gameplay';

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

  describe('Full Pipeline End-to-End', () => {
    it('should run full pipeline: generate -> run -> metrics -> snapshot -> report', () => {
      const seed = 12345;
      const config: ISimulationConfig = { ...STANDARD_LANCE, seed };

      // 1. Generate scenario
      const generator = new ScenarioGenerator(
        createDefaultUnitWeights(),
        createDefaultTerrainWeights(),
      );
      const random = new SeededRandom(seed);
      const scenario = generator.generate(config, random);

      expect(scenario).toBeDefined();
      expect(scenario.units).toHaveLength(8); // 4v4
      expect(scenario.currentState).toBeDefined();

      // 2. Run simulation
      const invariantRunner = createInvariantRunner();
      const simRunner = new SimulationRunner(seed, invariantRunner);
      const result = simRunner.run(config);

      expect(result).toBeDefined();
      expect(result.seed).toBe(seed);
      expect(result.turns).toBeGreaterThan(0);

      // 3. Collect metrics
      const metricsCollector = new MetricsCollector();
      metricsCollector.recordGame(result);
      const aggregate = metricsCollector.getAggregate();

      expect(aggregate.totalGames).toBe(1);
      expect(metricsCollector.getMetrics()).toHaveLength(1);

      // 4. Save snapshot if failed (simulate a failure scenario)
      const snapshotManager = new SnapshotManager(TEST_SNAPSHOT_DIR);
      if (result.violations.length > 0) {
        const filepath = snapshotManager.saveFailedScenario(result, config);
        expect(fs.existsSync(filepath)).toBe(true);
      }

      // 5. Generate report
      const reportGenerator = new ReportGenerator();
      const report = reportGenerator.generate(
        metricsCollector.getMetrics(),
        aggregate,
        config,
      );

      expect(report).toBeDefined();
      expect(report.summary.total).toBe(1);
      expect(report.config.seed).toBe(seed);
      expect(report.timestamp).toBeDefined();
    });

    it('should save report to file system', () => {
      const seed = 54321;
      const config: ISimulationConfig = { ...LIGHT_SKIRMISH, seed };

      const simRunner = new SimulationRunner(seed);
      const result = simRunner.run(config);

      const metricsCollector = new MetricsCollector();
      metricsCollector.recordGame(result);
      const aggregate = metricsCollector.getAggregate();

      const reportGenerator = new ReportGenerator();
      const outputPath = path.join(
        TEST_REPORT_DIR,
        'integration-test-report.json',
      );
      const savedPath = reportGenerator.saveTo(
        metricsCollector.getMetrics(),
        aggregate,
        config,
        outputPath,
      );

      expect(fs.existsSync(savedPath)).toBe(true);

      // Verify JSON is valid
      const content = fs.readFileSync(savedPath, 'utf-8');
      const parsed = JSON.parse(content) as { summary: { total: number } };
      expect(parsed.summary.total).toBe(1);
    });
  });

  describe('Reproducibility', () => {
    it('should allow replaying violations from saved snapshot', () => {
      const seed = 77777;
      const config: ISimulationConfig = { ...LIGHT_SKIRMISH, seed };

      // Run first simulation
      const runner1 = new SimulationRunner(seed);
      const result1 = runner1.run(config);

      // Save snapshot
      const snapshotManager = new SnapshotManager(TEST_SNAPSHOT_DIR);
      const filepath = snapshotManager.saveFailedScenario(result1, config);

      // Load snapshot and verify
      const loaded = snapshotManager.loadSnapshot(filepath);
      // Current recordings preserve the match ID. Only legacy snapshots
      // without a recorded opening use an ID derived from the snapshot seed.
      const opening = result1.events[0];
      expect(opening.type).toBe(GameEventType.GameCreated);
      expect(loaded.id).toBe(opening.gameId);
      expect(loaded.currentState.gameId).toBe(opening.gameId);
      // CombatPhysicalBaselineSchemaPack permits JSON null for a refused
      // physical attack. Keep every other value intact so NaN fails here.
      const expectedEvents = result1.events.map((event) => {
        if (event.type !== GameEventType.PhysicalAttackResolved) return event;
        const payload = event.payload as IPhysicalAttackResolvedPayload;
        if (payload.toHitNumber !== Infinity) return event;
        expect(payload).toMatchObject({ hit: false, roll: 0 });
        return { ...event, payload: { ...payload, toHitNumber: null } };
      });
      expect(loaded.events).toEqual(expectedEvents);

      // Run again with same seed and compare
      const runner2 = new SimulationRunner(seed);
      const result2 = runner2.run(config);

      expect(result1.turns).toBe(result2.turns);
      expect(result1.winner).toBe(result2.winner);
    });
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
});
