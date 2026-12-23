import * as fs from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';

import type { ISimulationConfig } from '@/simulation/core/types';
import type { ISimulationRunResult } from '@/simulation/runner/types';
import type { IEnvironmentalConditions } from '@/types/gameplay/EnvironmentalConditions';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { SnapshotManager } from '@/lib/simulation-files/SnapshotManager';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';
import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';

const ENV: IEnvironmentalConditions = {
  light: 'night',
  precipitation: 'snow',
  fog: 'none',
  blowingSand: false,
  wind: 'strong',
  gravity: 0.8,
  atmosphere: 'standard',
  temperature: 'extreme_cold',
};

function makeResult(
  seed: number,
  events: readonly IGameEvent[] = [],
): ISimulationRunResult {
  return {
    seed,
    winner: 'player',
    turns: 3,
    durationMs: 50,
    events,
    violations: [],
    keyMoments: [],
    anomalies: [],
    haltedByCriticalAnomaly: false,
  };
}

describe('SnapshotManager config preservation and trust boundary', () => {
  let manager: SnapshotManager;
  let snapshotDir: string;
  beforeEach(() => {
    snapshotDir = fs.mkdtempSync(
      path.join(tmpdir(), 'mekstation-snapshot-config-'),
    );
    manager = new SnapshotManager(snapshotDir);
  });
  afterEach(() => {
    fs.rmSync(snapshotDir, { recursive: true, force: true });
  });

  it('preserves optionalRules, seed, environmentalConditions, and objective victory condition when no GameCreated event is present', () => {
    const config: ISimulationConfig = {
      seed: 7771,
      turnLimit: 15,
      mapRadius: 7,
      unitCount: { player: 2, opponent: 2 },
      optionalRules: ['tacops_los1', 'maxtech-heat-scale'],
      objectiveType: ScenarioObjectiveType.Capture,
      environmentalConditions: ENV,
    };

    const filepath = manager.saveFailedScenario(makeResult(7771), config);
    const loaded = manager.loadSnapshot(filepath);

    expect(loaded.config).toEqual({
      mapRadius: 7,
      turnLimit: 15,
      victoryConditions: [ScenarioObjectiveType.Capture],
      optionalRules: ['tacops_los1', 'maxtech-heat-scale'],
      environmentalConditions: ENV,
      seed: 7771,
    });
  });

  it('prefers GameCreated.payload.config over outer snapshot wrapper and strips unknown keys', () => {
    const createdEvent: IGameEvent = {
      id: 'evt-created',
      gameId: 'sim-8882',
      sequence: 0,
      timestamp: '2026-12-12T00:00:00.000Z',
      type: GameEventType.GameCreated,
      turn: 0,
      phase: GamePhase.Initiative,
      payload: {
        config: {
          mapRadius: 9,
          turnLimit: 20,
          victoryConditions: ['elimination'],
          optionalRules: ['tacops_leg_damage'],
          campaignId: 'camp-snap',
          contractId: 'cont-snap',
          scenarioId: 'scen-snap',
          encounterId: 'enc-snap',
          fogOfWar: true,
          forcedWithdrawal: true,
          neuralInterfaceMode: 'bvdni',
          ...{ smuggledField: 'should-be-dropped' },
        },
        units: [],
      },
    };

    // Tampered outer snapshot.config tries to overwrite rules and geometry.
    const wrapperConfig: ISimulationConfig = {
      seed: 8882,
      turnLimit: 1,
      mapRadius: 2,
      unitCount: { player: 1, opponent: 1 },
      optionalRules: ['tampered-outer-rule'],
      environmentalConditions: ENV,
    };

    const filepath = manager.saveFailedScenario(
      makeResult(8882, [createdEvent]),
      wrapperConfig,
    );
    const loaded = manager.loadSnapshot(filepath);
    const cfgRecord = loaded.config as unknown as Record<string, unknown>;

    expect(loaded.config.mapRadius).toBe(9);
    expect(loaded.config.turnLimit).toBe(20);
    expect(loaded.config.victoryConditions).toEqual(['elimination']);
    expect(loaded.config.optionalRules).toEqual(['tacops_leg_damage']);
    expect(loaded.config.campaignId).toBe('camp-snap');
    expect(loaded.config.contractId).toBe('cont-snap');
    expect(loaded.config.scenarioId).toBe('scen-snap');
    expect(loaded.config.encounterId).toBe('enc-snap');
    expect(loaded.config.fogOfWar).toBe(true);
    expect(loaded.config.forcedWithdrawal).toBe(true);
    expect(loaded.config.neuralInterfaceMode).toBe('bvdni');
    // Falls back to snapshot seed & environmentalConditions only when GameCreated omitted them.
    expect(loaded.config.seed).toBe(8882);
    expect(loaded.config.environmentalConditions).toEqual(ENV);
    expect(cfgRecord.smuggledField).toBeUndefined();
  });

  it('preserves explicit GameCreated.payload.config.seed (including null) without letting outer snapshot.seed override it', () => {
    const createdEvent: IGameEvent = {
      id: 'evt-created-seed',
      gameId: 'sim-5555',
      sequence: 0,
      timestamp: '2026-12-12T00:00:00.000Z',
      type: GameEventType.GameCreated,
      turn: 0,
      phase: GamePhase.Initiative,
      payload: {
        config: {
          mapRadius: 5,
          turnLimit: 10,
          victoryConditions: ['destruction'],
          optionalRules: ['tacops_los1'],
          seed: 4242,
        },
        units: [],
      },
    };
    const filepath = manager.saveFailedScenario(
      makeResult(5555, [createdEvent]),
      {
        seed: 5555,
        turnLimit: 10,
        mapRadius: 5,
        unitCount: { player: 1, opponent: 1 },
      },
    );
    const loaded = manager.loadSnapshot(filepath);
    expect(loaded.config.seed).toBe(4242);
  });

  it('filters non-string optionalRules entries from malformed snapshot JSON without throwing', () => {
    const filepath = path.resolve(snapshotDir, 'malformed-rules.json');
    fs.writeFileSync(
      filepath,
      JSON.stringify({
        seed: 101,
        config: {
          seed: 101,
          mapRadius: 4,
          turnLimit: 5,
          unitCount: { player: 1, opponent: 1 },
          optionalRules: ['tacops_los1', 42, null, { bad: true }],
        },
        events: [],
        violations: [],
        timestamp: '2026-12-12T00:00:00.000Z',
      }),
      'utf-8',
    );
    const loaded = manager.loadSnapshot(filepath);
    expect(loaded.config.optionalRules).toEqual(['tacops_los1']);
  });
});
