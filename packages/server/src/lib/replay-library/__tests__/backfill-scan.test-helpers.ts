import { promises as fs } from 'node:fs';
import path from 'node:path';

import type { IReplayManifestEntry } from '@/lib/replay-library/types';

import { makeTempFolder } from '@/test-utils/tempFolders';
import { GameEventType, GameSide, ReplaySource } from '@/types/gameplay';
import { disableTestMode, enableTestMode } from '@/utils/logger';

import { scanReplayDirectory } from '../backfill-scan';

export async function makeTmpCwd(): Promise<string> {
  const dir = makeTempFolder('replay-library-backfill-');
  await fs.mkdir(path.join(dir, 'simulation-reports'), { recursive: true });
  return dir;
}

export async function writeIndexJson(
  cwd: string,
  contents: unknown,
): Promise<void> {
  await fs.writeFile(
    path.join(cwd, 'simulation-reports', 'replay-index.json'),
    JSON.stringify(contents, null, 2),
    'utf8',
  );
}

export async function writeNDJSON(
  filePath: string,
  events: ReadonlyArray<Record<string, unknown>>,
): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const body = events.map((e) => JSON.stringify(e)).join('\n');
  await fs.writeFile(filePath, body, 'utf8');
}

export function gameCreatedEvent(
  gameId: string,
  units: ReadonlyArray<Record<string, unknown>>,
  extraPayload: Record<string, unknown> = {},
  timestamp = '2026-05-07T12:00:00.000Z',
): Record<string, unknown> {
  return {
    id: `${gameId}-evt-1`,
    gameId,
    sequence: 1,
    timestamp,
    type: GameEventType.GameCreated,
    turn: 0,
    phase: 'initiative',
    payload: {
      config: {
        mapRadius: 8,
        turnLimit: 0,
        victoryConditions: [],
        optionalRules: [],
      },
      units,
      ...extraPayload,
    },
  };
}

/**
 * Synthesizes a `GameEnded` event. `turns` is optional so tests can exercise
 * the missing-field fallback.
 */
export function gameEndedEvent(
  gameId: string,
  winner: GameSide | 'draw',
  options: { turns?: number } = {},
  timestamp = '2026-05-07T12:30:00.000Z',
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    winner,
    reason: 'destruction',
  };
  if (typeof options.turns === 'number') {
    payload.turns = options.turns;
  }
  return {
    id: `${gameId}-evt-end`,
    gameId,
    sequence: 999,
    timestamp,
    type: GameEventType.GameEnded,
    turn: options.turns ?? 0,
    phase: 'end',
    payload,
  };
}

/**
 * Synthesizes a `TurnStarted` event — used when a fixture wants the
 * `turn_started`-count fallback to bite.
 */
export function turnStartedEvent(
  gameId: string,
  turn: number,
  sequence: number,
): Record<string, unknown> {
  return {
    id: `${gameId}-evt-turn-${turn}`,
    gameId,
    sequence,
    timestamp: '2026-05-07T12:10:00.000Z',
    type: GameEventType.TurnStarted,
    turn,
    phase: 'initiative',
    payload: {},
  };
}

export { fs, path, GameSide, ReplaySource, scanReplayDirectory };
export type { IReplayManifestEntry };

export function setupBackfillScanTestMode(): jest.SpyInstance {
  enableTestMode();
  return jest.spyOn(console, 'debug').mockImplementation();
}

export function teardownBackfillScanTestMode(): void {
  disableTestMode();
  jest.restoreAllMocks();
}
