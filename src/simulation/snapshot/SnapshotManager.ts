/**
 * SnapshotManager
 * Manages persistence and loading of failed simulation scenarios.
 */

import * as fs from 'fs';
import * as path from 'path';

import {
  GameEventType,
  GamePhase,
  GameStatus,
  type IGameConfig,
  type IGameCreatedPayload,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';
import { ScenarioObjectiveType } from '@/types/scenario/ScenarioInterfaces';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import { ISimulationConfig } from '../core/types';
import { IViolation } from '../invariants/types';
import { ISimulationRunResult } from '../runner/types';

export interface ISnapshot {
  readonly seed: number;
  readonly config: ISimulationConfig;
  readonly events: readonly IGameEvent[];
  readonly violations: readonly IViolation[];
  readonly timestamp: string;
}

function copyStringList(
  values: readonly string[] | undefined,
  fallback: readonly string[],
): readonly string[] {
  if (!Array.isArray(values)) {
    return [...fallback];
  }
  return values.filter((entry): entry is string => typeof entry === 'string');
}

function finiteSeedOrUndefined(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function extractCreatedGameConfig(
  events: readonly IGameEvent[] | undefined,
): IGameConfig | null {
  if (!Array.isArray(events)) {
    return null;
  }
  const created = events.find(
    (event) => event.type === GameEventType.GameCreated,
  );
  const payload = created?.payload as Partial<IGameCreatedPayload> | undefined;
  const candidate = payload?.config;
  if (
    candidate === undefined ||
    candidate === null ||
    typeof candidate !== 'object'
  ) {
    return null;
  }
  return candidate;
}

function resolveSnapshotGameConfig(snapshot: ISnapshot): IGameConfig {
  const fallbackSeed =
    finiteSeedOrUndefined(snapshot.seed) ??
    finiteSeedOrUndefined(snapshot.config.seed);
  const createdConfig = extractCreatedGameConfig(snapshot.events);

  if (createdConfig !== null) {
    const environmentalConditions =
      createdConfig.environmentalConditions ??
      snapshot.config.environmentalConditions;
    const seed =
      createdConfig.seed !== undefined ? createdConfig.seed : fallbackSeed;
    return {
      mapRadius: createdConfig.mapRadius,
      turnLimit: createdConfig.turnLimit,
      victoryConditions: copyStringList(createdConfig.victoryConditions, [
        'destruction',
      ]),
      optionalRules: copyStringList(createdConfig.optionalRules, []),
      ...(createdConfig.neuralInterfaceMode !== undefined
        ? { neuralInterfaceMode: createdConfig.neuralInterfaceMode }
        : {}),
      ...(createdConfig.fogOfWar !== undefined
        ? { fogOfWar: createdConfig.fogOfWar }
        : {}),
      ...(environmentalConditions !== undefined
        ? { environmentalConditions: { ...environmentalConditions } }
        : {}),
      ...(createdConfig.encounterId !== undefined
        ? { encounterId: createdConfig.encounterId }
        : {}),
      ...(createdConfig.campaignId !== undefined
        ? { campaignId: createdConfig.campaignId }
        : {}),
      ...(createdConfig.contractId !== undefined
        ? { contractId: createdConfig.contractId }
        : {}),
      ...(createdConfig.scenarioId !== undefined
        ? { scenarioId: createdConfig.scenarioId }
        : {}),
      ...(createdConfig.forcedWithdrawal !== undefined
        ? { forcedWithdrawal: createdConfig.forcedWithdrawal }
        : {}),
      ...(seed !== undefined ? { seed } : {}),
    };
  }

  const objectiveType = snapshot.config.objectiveType;
  const victoryConditions = [
    objectiveType === undefined ||
    objectiveType === ScenarioObjectiveType.Destroy
      ? 'destruction'
      : objectiveType,
  ];
  return {
    mapRadius: snapshot.config.mapRadius,
    turnLimit: snapshot.config.turnLimit,
    victoryConditions,
    optionalRules: copyStringList(snapshot.config.optionalRules, []),
    ...(snapshot.config.environmentalConditions !== undefined
      ? {
          environmentalConditions: {
            ...snapshot.config.environmentalConditions,
          },
        }
      : {}),
    ...(fallbackSeed !== undefined ? { seed: fallbackSeed } : {}),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isHydratableSnapshotLog(
  events: unknown,
): events is readonly IGameEvent[] {
  if (!Array.isArray(events) || events.length === 0) {
    return false;
  }

  let earliest: Record<string, unknown> | null = null;
  let earliestSequence = Infinity;
  for (const entry of events) {
    if (!isRecord(entry)) {
      return false;
    }
    const seq = entry.sequence;
    if (typeof seq !== 'number' || !Number.isFinite(seq)) {
      return false;
    }
    if (earliest === null || seq < earliestSequence) {
      earliest = entry;
      earliestSequence = seq;
    }
  }

  if (earliest === null || earliest.type !== GameEventType.GameCreated) {
    return false;
  }

  const payload = earliest.payload;
  if (!isRecord(payload) || !isRecord(payload.config)) {
    return false;
  }
  if (!Array.isArray(payload.units)) {
    return false;
  }

  return payload.units.every(
    (unit) =>
      isRecord(unit) && typeof unit.id === 'string' && unit.id.length > 0,
  );
}

export class SnapshotManager {
  private snapshotDir: string;

  constructor(snapshotDir: string = 'src/simulation/__snapshots__/failed') {
    this.snapshotDir = snapshotDir;
  }

  saveFailedScenario(
    result: ISimulationRunResult,
    config: ISimulationConfig,
  ): string {
    if (!fs.existsSync(this.snapshotDir)) {
      fs.mkdirSync(this.snapshotDir, { recursive: true });
    }

    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `${result.seed}_${timestamp}.json`;
    const filepath = path.resolve(this.snapshotDir, filename);

    const snapshot: ISnapshot = {
      seed: result.seed,
      config,
      events: result.events,
      violations: result.violations,
      timestamp: new Date().toISOString(),
    };

    fs.writeFileSync(filepath, JSON.stringify(snapshot, null, 2), 'utf-8');

    return filepath;
  }

  loadSnapshot(filepath: string): IGameSession {
    const content = fs.readFileSync(filepath, 'utf-8');
    const snapshot = JSON.parse(content) as ISnapshot;

    const gameConfig = resolveSnapshotGameConfig(snapshot);

    if (isHydratableSnapshotLog(snapshot.events)) {
      const hydrated = hydrateGameSessionFromEvents(
        `snapshot-${snapshot.seed}`,
        snapshot.events,
      );
      return {
        ...hydrated,
        createdAt:
          typeof hydrated.createdAt === 'string' &&
          hydrated.createdAt.length > 0
            ? hydrated.createdAt
            : snapshot.timestamp,
        updatedAt:
          typeof hydrated.updatedAt === 'string' &&
          hydrated.updatedAt.length > 0
            ? hydrated.updatedAt
            : snapshot.timestamp,
        config: gameConfig,
      };
    }

    return {
      id: `snapshot-${snapshot.seed}`,
      createdAt: snapshot.timestamp,
      updatedAt: snapshot.timestamp,
      config: gameConfig,
      units: [],
      events: snapshot.events,
      currentState: {
        gameId: `snapshot-${snapshot.seed}`,
        status: GameStatus.Active,
        turn: 1,
        phase: GamePhase.Initiative,
        activationIndex: 0,
        units: {},
        turnEvents: [],
      },
    };
  }

  listSnapshots(): string[] {
    if (!fs.existsSync(this.snapshotDir)) {
      return [];
    }

    return fs
      .readdirSync(this.snapshotDir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => path.resolve(this.snapshotDir, f));
  }

  deleteOldSnapshots(olderThanDays: number): number {
    const cutoffTime = Date.now() - olderThanDays * 24 * 60 * 60 * 1000;
    let deletedCount = 0;

    for (const filepath of this.listSnapshots()) {
      const stats = fs.statSync(filepath);
      if (stats.mtimeMs < cutoffTime) {
        fs.unlinkSync(filepath);
        deletedCount++;
      }
    }

    return deletedCount;
  }
}
