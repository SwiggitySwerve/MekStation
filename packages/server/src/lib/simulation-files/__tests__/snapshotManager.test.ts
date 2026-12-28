import * as fs from 'fs';
import * as path from 'path';

import type { ISnapshot } from '@/lib/simulation-files/SnapshotManager';
import type { ISimulationConfig } from '@/simulation/core/types';
import type { IViolation } from '@/simulation/invariants/types';
import type { ISimulationRunResult } from '@/simulation/runner/types';

import { SnapshotManager } from '@/lib/simulation-files/SnapshotManager';
import { makeTempFolder } from '@/test-utils/tempFolders';

function createTestResult(
  seed: number,
  violations: IViolation[] = [],
): ISimulationRunResult {
  return {
    seed,
    winner: 'player',
    turns: 5,
    durationMs: 100,
    events: [],
    violations,
    keyMoments: [],
    anomalies: [],
    haltedByCriticalAnomaly: false,
  };
}

function createTestConfig(): ISimulationConfig {
  return {
    seed: 12345,
    turnLimit: 10,
    unitCount: {
      player: 2,
      opponent: 2,
    },
    mapRadius: 5,
  };
}

describe('SnapshotManager', () => {
  let manager: SnapshotManager;

  let snapshotDir: string;

  beforeEach(() => {
    // Not made yet, so that saving has to create it.
    snapshotDir = path.join(makeTempFolder('mek-snapshots-'), 'test');
    manager = new SnapshotManager(snapshotDir);
  });

  describe('saveFailedScenario', () => {
    it('should create file with correct name format', () => {
      const result = createTestResult(12345);
      const config = createTestConfig();

      const filepath = manager.saveFailedScenario(result, config);

      expect(filepath).toMatch(/12345_\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}/);
      expect(filepath.endsWith('.json')).toBe(true);
      expect(fs.existsSync(filepath)).toBe(true);
    });

    it('should save valid JSON with all required fields', () => {
      const violation: IViolation = {
        invariant: 'checkUnitPositionUniqueness',
        severity: 'critical',
        message: 'Multiple units at same position',
        context: { position: { q: 0, r: 0 } },
      };
      const second: IViolation = {
        invariant: 'checkHeatNonNegative',
        severity: 'critical',
        message: 'Negative heat value',
        context: {},
      };
      const result = createTestResult(12345, [violation, second]);
      const config = createTestConfig();

      const filepath = manager.saveFailedScenario(result, config);

      const content = fs.readFileSync(filepath, 'utf-8');
      const snapshot = JSON.parse(content) as ISnapshot;

      expect(snapshot.seed).toBe(12345);
      expect(snapshot.config).toEqual(config);
      expect(snapshot.events).toEqual([]);
      expect(snapshot.violations).toEqual([violation, second]);
      expect(snapshot.timestamp).toBeDefined();
      expect(new Date(snapshot.timestamp).getTime()).toBeGreaterThan(0);
    });

    it('should pretty-print JSON with 2-space indentation', () => {
      const result = createTestResult(12345);
      const config = createTestConfig();

      const filepath = manager.saveFailedScenario(result, config);

      const content = fs.readFileSync(filepath, 'utf-8');

      expect(content).toContain('  "seed"');
      expect(content).toContain('  "config"');
    });

    it('should handle multiple snapshots with same seed', () => {
      const result = createTestResult(12345);
      const config = createTestConfig();

      const filepath1 = manager.saveFailedScenario(result, config);

      // Wait 1ms to ensure different timestamp
      const start = Date.now();
      while (Date.now() - start < 2) {
        // Busy wait
      }

      const filepath2 = manager.saveFailedScenario(result, config);

      expect(filepath1).not.toBe(filepath2);
      expect(fs.existsSync(filepath1)).toBe(true);
      expect(fs.existsSync(filepath2)).toBe(true);
    });
  });

  describe('loadSnapshot', () => {
    it('should load snapshot and return IGameSession', () => {
      const result = createTestResult(12345);
      const config = createTestConfig();

      const filepath = manager.saveFailedScenario(result, config);
      const session = manager.loadSnapshot(filepath);

      expect(session.id).toMatch(/^snapshot-12345/);
      expect(session.config.mapRadius).toBe(5);
      expect(session.config.turnLimit).toBe(10);
      expect(session.events).toEqual([]);
    });

    it('should throw error if file does not exist', () => {
      const fakePath = path.join(snapshotDir, 'nonexistent.json');

      expect(() => manager.loadSnapshot(fakePath)).toThrow();
    });

    it('should throw error if JSON is invalid', () => {
      fs.mkdirSync(snapshotDir, { recursive: true });
      const filepath = path.join(snapshotDir, 'invalid.json');
      fs.writeFileSync(filepath, 'not valid json', 'utf-8');

      expect(() => manager.loadSnapshot(filepath)).toThrow();
    });
  });
});
