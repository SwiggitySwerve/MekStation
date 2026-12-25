/**
 * Tests for JSON report generator
 */

import * as fs from 'fs';
import * as path from 'path';

import type { ISimulationReport } from '@/lib/simulation-files/ReportTypes';

import { ReportGenerator } from '@/lib/simulation-files/ReportGenerator';
import { ISimulationConfig } from '@/simulation/core/types';
import {
  ISimulationMetrics,
  IAggregateMetrics,
} from '@/simulation/metrics/types';

describe('ReportGenerator', () => {
  let generator: ReportGenerator;

  beforeEach(() => {
    generator = new ReportGenerator();
  });

  describe('save()', () => {
    const testOutputDir = 'simulation-reports/test';

    afterEach(() => {
      if (fs.existsSync(testOutputDir)) {
        fs.rmSync(testOutputDir, { recursive: true, force: true });
      }
    });

    it('should create directory if it does not exist', () => {
      const report: ISimulationReport = {
        timestamp: '2026-02-01T10:00:00.000Z',
        generatedBy: 'MekStation Simulation System v0.1.0',
        config: {
          seed: 12345,
          turnLimit: 100,
          unitCount: { player: 4, opponent: 4 },
          mapRadius: 10,
        },
        summary: {
          total: 0,
          passed: 0,
          failed: 0,
          passRate: 0,
        },
        metrics: {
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
        },
        violations: [],
        violationCount: 0,
        performance: {
          totalDurationMs: 0,
          avgGameMs: 0,
          avgTurnMs: 0,
        },
        failedSeeds: [],
      };

      const filePath = path.join(testOutputDir, 'nested', 'test-report.json');
      generator.save(report, filePath);

      expect(fs.existsSync(filePath)).toBe(true);
    });

    it('should save pretty-printed JSON', () => {
      const report: ISimulationReport = {
        timestamp: '2026-02-01T10:00:00.000Z',
        generatedBy: 'MekStation Simulation System v0.1.0',
        config: {
          seed: 12345,
          turnLimit: 100,
          unitCount: { player: 4, opponent: 4 },
          mapRadius: 10,
        },
        summary: {
          total: 1,
          passed: 1,
          failed: 0,
          passRate: 100,
        },
        metrics: {
          totalGames: 1,
          playerWins: 1,
          opponentWins: 0,
          draws: 0,
          incompleteGames: 0,
          avgTurns: 10,
          avgDurationMs: 1000,
          avgPlayerUnitsDestroyed: 1,
          avgOpponentUnitsDestroyed: 4,
          totalViolations: 0,
          violationsByType: {},
          violationsBySeverity: { critical: 0, warning: 0 },
          playerWinRate: 100,
          opponentWinRate: 0,
          drawRate: 0,
        },
        violations: [],
        violationCount: 0,
        performance: {
          totalDurationMs: 1000,
          avgGameMs: 1000,
          avgTurnMs: 100,
        },
        failedSeeds: [],
      };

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
  });
});
