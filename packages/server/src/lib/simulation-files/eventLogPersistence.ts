/**
 * Always-On Event Log Persistence
 *
 * Every CLI swarm encounter persists
 * its full chronological event log to disk in NDJSON format, one
 * `IGameEvent` per line, no wrapper object, no schema-version field.
 *
 * Swarm logs go to `simulation-reports/swarm/<gameId>.jsonl`. Files in the
 * older flat layout stay readable by the backfill scan.
 *
 * Per design D3, events are written in the order returned by
 * `result.events` (which the runner populates in monotonically-increasing
 * `IGameEvent.sequence` order). This module MUST NOT re-sort, filter,
 * or transform — it's a pure persistence layer over the runtime contract.
 */

import * as fsPromises from 'fs/promises';
import * as path from 'path';

import type { IGameEvent } from '@/types/gameplay';

import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';

/**
 * Persist a single game's event log as NDJSON.
 *
 * @param gameId    Stable game identifier — becomes the file basename.
 * @param events    Chronological event list, monotonically increasing on
 *                  `IGameEvent.sequence` (the runner's emit order). The
 *                  function does not re-sort.
 * @param outputDir Already-resolved per-CLI-invocation directory (e.g.
 *                  `simulation-reports/games/2026-05-06T15-23-04-001Z/`).
 *                  Created with `recursive: true` if missing.
 * @returns         The absolute path of the file written.
 *
 * The function is safe to call concurrently across distinct `gameId`s —
 * `mkdir({ recursive: true })` tolerates the directory already existing,
 * and each call writes a different file. It MUST NOT be called twice for
 * the same `gameId` in one invocation (the second call would clobber).
 */
export async function writeEventLog(
  gameId: string,
  events: readonly IGameEvent[],
  outputDir: string,
): Promise<string> {
  await fsPromises.mkdir(outputDir, { recursive: true });

  // NDJSON: one JSON-encoded event per line, `\n` separator, no trailing
  // newline (per spec). An empty event list yields an empty file — that's
  // a legitimate state for a 0-turn run that produced no events, and the
  // line-count assertion in tests still holds.
  const body = events.map((event) => serializeEvent(event)).join('\n');
  const filePath = path.resolve(outputDir, `${gameId}.jsonl`);
  await fsPromises.writeFile(filePath, body, 'utf-8');

  return filePath;
}

/**
 * Resolve the swarm partition directory rooted at the supplied `cwd`
 * (or `process.cwd()` when omitted). Tests inject a tmpdir to avoid
 * polluting the real `simulation-reports/swarm/` directory.
 */
function resolveSwarmPartitionDir(cwd?: string): string {
  return path.resolve(cwd ?? process.cwd(), 'simulation-reports', 'swarm');
}

/**
 * `writeEventLog` into `<cwd or process.cwd()>/simulation-reports/swarm/`.
 */
export async function writeSwarmEventLog(
  gameId: string,
  events: readonly IGameEvent[],
  cwd?: string,
): Promise<string> {
  const partitionDir = resolveSwarmPartitionDir(cwd);
  return writeEventLog(gameId, events, partitionDir);
}
