/**
 * Event logs as NDJSON: one `IGameEvent` per line, in the given order, with no
 * re-sorting or filtering and no final newline. The backfill scan also reads
 * the older flat layout.
 */

import * as fsPromises from 'fs/promises';
import * as path from 'path';

import type { IGameEvent } from '@/types/gameplay';

import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';

/**
 * Writes `<outputDir>/<gameId>.jsonl`, replacing any earlier write for that
 * game, and returns its path.
 */
export async function writeEventLog(
  gameId: string,
  events: readonly IGameEvent[],
  outputDir: string,
): Promise<string> {
  await fsPromises.mkdir(outputDir, { recursive: true });

  const body = events.map((event) => serializeEvent(event)).join('\n');
  const filePath = path.resolve(outputDir, `${gameId}.jsonl`);
  await fsPromises.writeFile(filePath, body, 'utf-8');

  return filePath;
}

function resolveSwarmPartitionDir(cwd?: string): string {
  return path.resolve(cwd ?? process.cwd(), 'simulation-reports', 'swarm');
}

export async function writeSwarmEventLog(
  gameId: string,
  events: readonly IGameEvent[],
  cwd?: string,
): Promise<string> {
  const partitionDir = resolveSwarmPartitionDir(cwd);
  return writeEventLog(gameId, events, partitionDir);
}
