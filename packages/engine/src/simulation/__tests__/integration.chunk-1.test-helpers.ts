/**
 * Integration Tests for Simulation System
 *
 * Tests the pipeline: generate -> run -> collect metrics. The cases that save
 * snapshots and reports are in the server's `integration.reportAndSnapshot.test.ts`.
 * Also validates statistical properties (win rates, reproducibility) over 100 games.
 */

import { GameEventType } from '@/types/gameplay';

import type { ISimulationConfig } from '../core/types';
import type { ISimulationRunResult } from '../runner/types';

import { SeededRandom } from '../core/SeededRandom';
import { STANDARD_LANCE, LIGHT_SKIRMISH } from '../generator/presets';
import {
  ScenarioGenerator,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
} from '../generator/ScenarioGenerator';
import { MetricsCollector } from '../metrics/MetricsCollector';
import { BatchRunner } from '../runner/BatchRunner';
import { SimulationRunner } from '../runner/SimulationRunner';
import { createInvariantRunner } from './integration.fixtures.test-helpers';

function readPositiveIntEnv(name: string, fallback: number): number {
  const parsed = Number.parseInt(process.env[name] ?? '', 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

// Test configuration
const STATISTICAL_GAME_COUNT = readPositiveIntEnv('SIMULATION_COUNT', 100);
// Default widened 1500 -> 2500 (3x the isolated measurement, per the repo
// perf-budget convention used by PROFILE_RUNNER_BUDGET_MS above). Reason:
// this assertion is explicitly a CONTENDED ceiling, but 1500 did not
// actually accommodate contention. Measured 2026-08-22 on a current dev
// box: 853 ms/game isolated vs 1706-1728 ms/game in the full ~32.6k-test
// unit run (two consecutive runs), i.e. Jest worker contention doubles the
// recorded per-game duration while the engine itself is unchanged. 2500
// still fails on a real runaway (a 2x engine regression lands near 3400 ms
// contended). CI lanes pin their own value via env and are unaffected.
const PROFILE_AVG_GAME_BUDGET_MS = readPositiveIntEnv(
  'SIMULATION_PROFILE_AVG_GAME_BUDGET_MS',
  2500,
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

// Statistical proofs are only meaningful at the full batch size: at the CI
// smoke count (SIMULATION_COUNT=5) batch-wide existence assertions can
// legitimately observe zero occurrences. Smoke runs keep structure-only
// checks; the full default (local runs + the nightly full-size lane, tracker
// W4.4) gets real existence teeth. Pattern follows the statisticalIt gate in
// swarm-pilot-skills-batch.test.ts (2026-06-09 audit finding E-5 fix);
// applied here for finding E-4.
const STATISTICAL_PROOF_GAME_MIN = 100;
const statisticalIt =
  STATISTICAL_GAME_COUNT >= STATISTICAL_PROOF_GAME_MIN ? it : it.skip;

describe('Simulation System Integration', () => {
  describe('Full Pipeline End-to-End', () => {
    it('should handle batch simulation with metrics collection', () => {
      const config: ISimulationConfig = { ...LIGHT_SKIRMISH, seed: 10000 };
      const batchRunner = new BatchRunner();
      const metricsCollector = new MetricsCollector();

      const results = batchRunner.runBatch(10, config);

      for (const result of results) {
        metricsCollector.recordGame(result);
      }

      const aggregate = metricsCollector.getAggregate();

      expect(aggregate.totalGames).toBe(10);
      expect(
        aggregate.playerWins +
          aggregate.opponentWins +
          aggregate.draws +
          aggregate.incompleteGames,
      ).toBe(10);
    });
  });

  describe('Statistical Validation', () => {
    let batchResults: ISimulationRunResult[];
    let metricsCollector: MetricsCollector;
    let aggregate: ReturnType<MetricsCollector['getAggregate']>;

    beforeAll(() => {
      const config: ISimulationConfig = { ...STANDARD_LANCE, seed: 50000 };
      const batchRunner = new BatchRunner();

      batchResults = batchRunner.runBatch(
        STATISTICAL_GAME_COUNT,
        config,
        undefined,
        undefined,
        createInvariantRunner(),
      );

      metricsCollector = new MetricsCollector();
      for (const result of batchResults) {
        metricsCollector.recordGame(result);
      }
      aggregate = metricsCollector.getAggregate();
    }, 120000); // 2 minute timeout for 100 games

    it(`should complete ${STATISTICAL_GAME_COUNT} games`, () => {
      expect(batchResults).toHaveLength(STATISTICAL_GAME_COUNT);
    });

    it('should keep win/loss accounting consistent at any batch size', () => {
      // Honest replacement for the pre-audit "balanced win rates (40-60%
      // range for MVP)" test (2026-06-09 audit finding E-4): that test's
      // only live assertion was totalGames > 0 — its win-rate branch was
      // dead code because completedGames is 0 at EVERY batch size for this
      // config (verified by direct measurement 2026-06-10: 0 of 100
      // STANDARD_LANCE games finish inside turnLimit 20; minimal units
      // carry too much HP to be destroyed that fast). Win-rate balance is
      // proven with real teeth in swarm-pilot-skills-batch.test.ts (E-5
      // fix), which uses a 100-turn cap so games actually complete.
      expect(aggregate.totalGames).toBe(STATISTICAL_GAME_COUNT);
      expect(
        aggregate.playerWins +
          aggregate.opponentWins +
          aggregate.draws +
          aggregate.incompleteGames,
      ).toBe(aggregate.totalGames);
    });

    statisticalIt(
      'should produce real combat activity in nearly every statistical-batch game',
      () => {
        // Existence teeth for the statistical batch (audit E-4): a
        // regression that silences the combat pipeline (no attacks, no
        // damage, no falls) must fail loudly at the full batch size instead
        // of sliding through structure-only checks. Thresholds calibrated
        // by direct measurement 2026-06-10 at N=100, seed 50000: 100/100
        // games with AttackResolved, 100/100 with DamageApplied, 96/100
        // with UnitFell. Margins leave room for seeded drift when
        // unrelated rules change.
        const gamesWithAttacks = batchResults.filter((r) =>
          r.events.some((e) => e.type === GameEventType.AttackResolved),
        ).length;
        const gamesWithDamage = batchResults.filter((r) =>
          r.events.some((e) => e.type === GameEventType.DamageApplied),
        ).length;
        const gamesWithFalls = batchResults.filter((r) =>
          r.events.some((e) => e.type === GameEventType.UnitFell),
        ).length;

        expect(gamesWithAttacks).toBeGreaterThanOrEqual(
          STATISTICAL_GAME_COUNT * 0.9,
        );
        expect(gamesWithDamage).toBeGreaterThanOrEqual(
          STATISTICAL_GAME_COUNT * 0.9,
        );
        expect(gamesWithFalls).toBeGreaterThan(STATISTICAL_GAME_COUNT * 0.5);
      },
    );

    it('should have less than 5% games with violations', () => {
      const isInvariantViolation = (v: { invariant: string }) =>
        !v.invariant.startsWith('detector:');

      const gamesWithViolations = batchResults.filter(
        (r) => r.violations.filter(isInvariantViolation).length > 0,
      ).length;
      const violationRate =
        (gamesWithViolations / STATISTICAL_GAME_COUNT) * 100;

      expect(violationRate).toBeLessThan(5);
    });

    it('should have no systematic violations (same violation in >10% of games)', () => {
      const violationCounts: Record<string, number> = {};

      for (const result of batchResults) {
        for (const violation of result.violations) {
          if (violation.invariant.startsWith('detector:')) continue;
          violationCounts[violation.invariant] =
            (violationCounts[violation.invariant] || 0) + 1;
        }
      }

      const threshold = STATISTICAL_GAME_COUNT * 0.1;
      for (const [type, count] of Object.entries(violationCounts)) {
        expect(count).toBeLessThanOrEqual(threshold);
      }
    });

    it('should complete within concurrent-suite per-game budget', () => {
      const totalDuration = batchResults.reduce(
        (sum, r) => sum + r.durationMs,
        0,
      );
      const avgDuration = totalDuration / STATISTICAL_GAME_COUNT;

      // Keep the statistical batch under a coarse per-game ceiling even when
      // Jest runs this suite beside other simulation workers. Full-suite Jest
      // contention can push individual recorded game durations far above the
      // isolated profile. Keep this coarse enough for full-suite contention
      // while still catching runaway per-game regressions.
      expectWithinPinnedBudget(
        'SIMULATION_PROFILE_AVG_GAME_BUDGET_MS',
        avgDuration,
        PROFILE_AVG_GAME_BUDGET_MS,
      );
    });
  });

  describe('Reproducibility', () => {
    // Re-enabled (2026-06-09 audit finding E-3): this was skipped against a
    // determinism gap exposed when MAX_TURNS was raised 10 → 100, with the
    // skip pointing at a "simulation engine determinism audit" follow-up.
    // That follow-up landed (the determinism-audit CI lane bans unseeded
    // Math.random() in the combat pipeline, and the W0 audit wave restored
    // the seeded-dice reverts); the skip itself was untracked and stale.
    // Verified green at STANDARD_LANCE seed 99999 on re-enable.
    it('should produce identical results for same seed', () => {
      const seed = 99999;
      const config: ISimulationConfig = { ...STANDARD_LANCE, seed };

      const runner1 = new SimulationRunner(seed);
      const result1 = runner1.run(config);

      const runner2 = new SimulationRunner(seed);
      const result2 = runner2.run(config);

      expect(result1.winner).toBe(result2.winner);
      expect(result1.turns).toBe(result2.turns);
      expect(result1.events.length).toBe(result2.events.length);
      expect(result1.violations.length).toBe(result2.violations.length);
    });

    it('should produce identical scenarios for same seed', () => {
      const seed = 88888;
      const config: ISimulationConfig = { ...STANDARD_LANCE, seed };

      const generator = new ScenarioGenerator(
        createDefaultUnitWeights(),
        createDefaultTerrainWeights(),
      );

      const random1 = new SeededRandom(seed);
      const scenario1 = generator.generate(config, random1);

      const random2 = new SeededRandom(seed);
      const scenario2 = generator.generate(config, random2);

      expect(scenario1.units.length).toBe(scenario2.units.length);
      expect(scenario1.id).toBe(scenario2.id);

      // Compare unit positions
      const unitIds1 = Object.keys(scenario1.currentState.units).sort();
      const unitIds2 = Object.keys(scenario2.currentState.units).sort();
      expect(unitIds1).toEqual(unitIds2);
    });

    it('should produce different results for different seeds', () => {
      const config1: ISimulationConfig = { ...LIGHT_SKIRMISH, seed: 11111 };
      const config2: ISimulationConfig = { ...LIGHT_SKIRMISH, seed: 22222 };

      const runner1 = new SimulationRunner(11111);
      const result1 = runner1.run(config1);

      const runner2 = new SimulationRunner(22222);
      const result2 = runner2.run(config2);

      const rolls = ({ events }: typeof result1) =>
        events.flatMap(({ payload }) =>
          'roll' in payload ? [payload.roll] : [],
        );
      expect(rolls(result1)).not.toEqual(rolls(result2));
    });
  });
});
