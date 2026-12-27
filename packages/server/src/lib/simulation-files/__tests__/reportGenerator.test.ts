/**
 * Tests for JSON report generator
 */

import * as fs from 'fs';
import * as path from 'path';

import type { ISimulationReport } from '@/lib/simulation-files/ReportTypes';
import type { ISimulationConfig } from '@/simulation/core/types';
import type { IViolation } from '@/simulation/invariants/types';
import type {
  ISimulationMetrics,
  IAggregateMetrics,
} from '@/simulation/metrics/types';

import { ReportGenerator } from '@/lib/simulation-files/ReportGenerator';

const config: ISimulationConfig = {
  seed: 12345,
  turnLimit: 100,
  unitCount: { player: 4, opponent: 4 },
  mapRadius: 10,
};

/** The report passes the aggregate through, so one serves every case. */
const aggregate: IAggregateMetrics = {
  totalGames: 0,
  playerWins: 0,
  opponentWins: 0,
  draws: 0,
  incompleteGames: 0,
  avgTurns: 0,
  avgDurationMs: 0,
  avgPlayerUnitsDestroyed: 0,
  avgOpponentUnitsDestroyed: 0,
  totalViolations: 0,
  violationsByType: {},
  violationsBySeverity: { critical: 0, warning: 0 },
  playerWinRate: 0,
  opponentWinRate: 0,
  drawRate: 0,
};

/** One game; the report reads only its seed, turns, time and violations. */
function game(
  seed: number,
  overrides: Partial<ISimulationMetrics> = {},
): ISimulationMetrics {
  return {
    seed,
    timestamp: '2026-02-01T10:00:00.000Z',
    winner: 'player',
    turns: 10,
    durationMs: 1000,
    violations: [],
    playerUnitsStart: 4,
    playerUnitsEnd: 3,
    opponentUnitsStart: 4,
    opponentUnitsEnd: 0,
    totalDamageDealt: { player: 100, opponent: 50 },
    criticalHitsLanded: 0,
    componentDestroyedCount: 0,
    ammoExplosions: 0,
    shutdowns: 0,
    falls: 0,
    pilotHits: 0,
    ...overrides,
  };
}

function violation(
  severity: IViolation['severity'],
  invariant = 'test',
): IViolation {
  return { invariant, severity, message: 'test', context: {} };
}

describe('ReportGenerator', () => {
  let generator: ReportGenerator;

  beforeEach(() => {
    generator = new ReportGenerator();
  });

  describe('generate()', () => {
    it('should generate report with empty metrics', () => {
      const report = generator.generate([], aggregate, config);

      expect(report).toBeDefined();
      expect(report.timestamp).toMatch(
        /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
      );
      expect(report.config).toEqual(config);
      expect(report.summary.total).toBe(0);
      expect(report.summary.passed).toBe(0);
      expect(report.summary.failed).toBe(0);
      expect(report.summary.passRate).toBe(0);
      expect(report.metrics).toEqual(aggregate);
      expect(report.violations).toEqual([]);
      expect(report.failedSeeds).toEqual([]);
    });

    it('should generate report with valid metrics', () => {
      const report = generator.generate(
        [
          game(1),
          game(2, {
            violations: [violation('critical', 'checkUnitPositionUniqueness')],
          }),
          game(3),
        ],
        aggregate,
        config,
      );

      expect(report.summary.total).toBe(3);
      expect(report.summary.passed).toBe(2);
      expect(report.summary.failed).toBe(1);
      expect(report.summary.passRate).toBe(66.67);
      expect(report.violations).toHaveLength(1);
      expect(report.violations[0].seed).toBe(2);
      expect(report.violations[0].type).toBe('checkUnitPositionUniqueness');
      expect(report.failedSeeds).toEqual([2]);
    });

    it('should calculate pass rate correctly', () => {
      const report = generator.generate(
        [
          game(1),
          game(2, { violations: [violation('critical')] }),
          game(3, { violations: [violation('warning')] }),
          game(4),
        ],
        aggregate,
        config,
      );

      // 2 games with violations, 2 without
      expect(report.summary.passed).toBe(2);
      expect(report.summary.failed).toBe(2);
      expect(report.summary.passRate).toBe(50);
    });

    it('should extract failed seeds correctly', () => {
      const report = generator.generate(
        [
          game(100, { violations: [violation('critical')] }),
          game(200),
          game(300, { violations: [violation('warning')] }),
        ],
        aggregate,
        config,
      );

      expect(report.failedSeeds).toEqual([100, 300]);
    });

    it('should include performance metrics', () => {
      const report = generator.generate(
        [game(1), game(2, { turns: 20, durationMs: 2000 })],
        aggregate,
        config,
      );

      expect(report.performance.totalDurationMs).toBe(3000);
      expect(report.performance.avgGameMs).toBe(1500);
      expect(report.performance.avgTurnMs).toBe(100); // 3000ms / 30 turns
    });

    it('should handle zero turns gracefully', () => {
      const report = generator.generate(
        [game(1, { winner: null, turns: 0, durationMs: 100 })],
        aggregate,
        config,
      );

      expect(report.performance.avgTurnMs).toBe(0);
    });
  });

  describe('save() and saveTo()', () => {
    const testOutputDir = 'simulation-reports/test';

    afterEach(() => {
      if (fs.existsSync(testOutputDir)) {
        fs.rmSync(testOutputDir, { recursive: true, force: true });
      }
    });

    it('should create directory if it does not exist', () => {
      const report = generator.generate([], aggregate, config);

      const filePath = path.join(testOutputDir, 'nested', 'test-report.json');
      generator.save(report, filePath);

      expect(fs.existsSync(filePath)).toBe(true);
    });

    it('should save pretty-printed JSON', () => {
      const report = generator.generate([], aggregate, config);

      const filePath = path.join(testOutputDir, 'pretty-report.json');
      generator.save(report, filePath);

      const content = fs.readFileSync(filePath, 'utf-8');

      // Check for indentation (pretty-printed)
      expect(content).toContain('  "timestamp"');
      expect(content).toContain('  "summary"');

      // Verify it's valid JSON
      const parsed = JSON.parse(content) as ISimulationReport;
      expect(parsed.timestamp).toBe(report.timestamp);
    });

    it('should generate and save report in one call', () => {
      const filePath = path.join(testOutputDir, 'combined-report.json');
      const returnedPath = generator.saveTo(
        [game(1)],
        aggregate,
        config,
        filePath,
      );

      expect(returnedPath).toBe(filePath);
      expect(fs.existsSync(filePath)).toBe(true);

      const content = fs.readFileSync(filePath, 'utf-8');
      const parsed = JSON.parse(content) as ISimulationReport;
      expect(parsed.summary.total).toBe(1);
    });
  });
});
