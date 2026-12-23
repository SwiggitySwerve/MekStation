/**
 * Shape recognition for carried files. Works on the exact bytes that were
 * hashed, so validation and the content proof see the same input. Existing
 * owners decide each shape where one exists: `isGameEvent` and
 * `deserializeEvent` for event lines, the `ReplaySource` enum for index
 * entries, and `parseBundle` / `isBundleVersionCompatible` for vault exports.
 * See RULES.md §Shapes.
 *
 * @spec openspec/specs/replay-library/spec.md
 * @spec openspec/specs/vault-sync/spec.md
 * @spec openspec/specs/simulation-system/spec.md
 */

import path from 'node:path';

import type { FileShapeSummary } from '@/services/persistence/cutover/files/fileCutoverTypes';

import { FileRecordKind } from '@/services/persistence/cutover/files/fileCutoverTypes';
import {
  BUNDLE_FILE_EXTENSION,
  isBundleVersionCompatible,
  parseBundle,
} from '@/services/vault/BundleService';
import { ReplaySource } from '@/types/gameplay';
import { isGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import { deserializeEvent } from '@/utils/gameplay/gameEvents/serialization';

import { resolveManifestLink } from './fileCutoverPaths';

export const REPLAY_INDEX_BASENAME = 'replay-index.json';

const REPLAY_SOURCES: ReadonlySet<string> = new Set(
  Object.values(ReplaySource),
);

export type ShapeResult =
  | { readonly ok: true; readonly summary: FileShapeSummary }
  | { readonly ok: false; readonly detail: string };

const reject = (detail: string): ShapeResult => ({ ok: false, detail });

/** File-name rule per kind; checked before any bytes are read. */
export function kindMatchesPath(
  kind: FileRecordKind,
  filePath: string,
): boolean {
  const base = path.posix.basename(filePath);
  switch (kind) {
    case FileRecordKind.ReplayLog:
      return base.endsWith('.jsonl') && base.length > '.jsonl'.length;
    case FileRecordKind.ReplayIndex:
      return base === REPLAY_INDEX_BASENAME;
    case FileRecordKind.SimulationSnapshot:
      return base.endsWith('.json') && base !== REPLAY_INDEX_BASENAME;
    case FileRecordKind.VaultBundle:
      return (
        base.endsWith(BUNDLE_FILE_EXTENSION) &&
        base.length > BUNDLE_FILE_EXTENSION.length
      );
    default:
      return false;
  }
}

function decodeUtf8(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return null;
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return null;
  }
}

function parseJson(text: string): { value: unknown } | null {
  try {
    return { value: JSON.parse(text) as unknown };
  } catch {
    return null;
  }
}

function recognizeReplayLog(text: string): ShapeResult {
  const lines = text.length === 0 ? [] : text.split('\n');
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  const gameIds: string[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    let event: unknown;
    try {
      event = deserializeEvent(lines[index]);
    } catch {
      return reject(`line ${index + 1} is not JSON`);
    }
    if (!isGameEvent(event)) {
      return reject(`line ${index + 1} is not a game event`);
    }
    if (!gameIds.includes(event.gameId)) gameIds.push(event.gameId);
  }
  return {
    ok: true,
    summary: {
      kind: FileRecordKind.ReplayLog,
      eventCount: lines.length,
      gameIds,
    },
  };
}

function recognizeReplayIndex(indexPath: string, value: unknown): ShapeResult {
  if (!Array.isArray(value)) return reject('index is not a JSON array');
  const linkedPaths: string[] = [];
  for (let index = 0; index < value.length; index += 1) {
    const entry = value[index] as Record<string, unknown> | null;
    const at = `entry ${index}`;
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return reject(`${at} is not an object`);
    }
    if (typeof entry.id !== 'string' || entry.id.length === 0) {
      return reject(`${at} has no id`);
    }
    if (
      typeof entry.replaySource !== 'string' ||
      !REPLAY_SOURCES.has(entry.replaySource)
    ) {
      return reject(`${at} has an unrecognized replaySource`);
    }
    if (typeof entry.path !== 'string') return reject(`${at} has no path`);
    if (path.posix.basename(entry.path) !== `${entry.id}.jsonl`) {
      return reject(`${at} path basename does not match id`);
    }
    const link = resolveManifestLink(indexPath, entry.path);
    if ('code' in link) return reject(`${at}: ${link.detail}`);
    linkedPaths.push(link.path);
  }
  return {
    ok: true,
    summary: {
      kind: FileRecordKind.ReplayIndex,
      entryCount: value.length,
      linkedPaths,
    },
  };
}

function recognizeSnapshot(value: unknown): ShapeResult {
  const snapshot = value as Record<string, unknown> | null;
  if (typeof snapshot !== 'object' || snapshot === null) {
    return reject('snapshot is not an object');
  }
  if (typeof snapshot.seed !== 'number' || !Number.isFinite(snapshot.seed)) {
    return reject('snapshot seed is not a finite number');
  }
  if (typeof snapshot.config !== 'object' || snapshot.config === null) {
    return reject('snapshot config is missing');
  }
  if (typeof snapshot.timestamp !== 'string') {
    return reject('snapshot timestamp is missing');
  }
  if (!Array.isArray(snapshot.violations)) {
    return reject('snapshot violations is not an array');
  }
  const events = snapshot.events;
  if (!Array.isArray(events)) return reject('snapshot events is not an array');
  const bad = events.findIndex((event) => !isGameEvent(event));
  if (bad >= 0) return reject(`snapshot event ${bad} is not a game event`);
  return {
    ok: true,
    summary: {
      kind: FileRecordKind.SimulationSnapshot,
      seed: snapshot.seed,
      eventCount: events.length,
      violationCount: snapshot.violations.length,
    },
  };
}

function recognizeVaultBundle(text: string): ShapeResult {
  try {
    const bundle = parseBundle(text);
    const { version, contentType, itemCount } = bundle.metadata;
    if (typeof version !== 'string' || typeof contentType !== 'string') {
      return reject('bundle metadata version or contentType is not a string');
    }
    if (typeof itemCount !== 'number') {
      return reject('bundle metadata itemCount is not a number');
    }
    return {
      ok: true,
      summary: {
        kind: FileRecordKind.VaultBundle,
        bundleVersion: version,
        contentType,
        itemCount,
        versionCompatible: isBundleVersionCompatible(version),
      },
    };
  } catch (error) {
    return reject(error instanceof Error ? error.message : 'invalid bundle');
  }
}

/** Recognizes `bytes` as `kind`, or explains why it cannot. */
export function recognizeFileShape(
  kind: FileRecordKind,
  filePath: string,
  bytes: Uint8Array,
): ShapeResult {
  if (!kindMatchesPath(kind, filePath)) {
    return reject(`file name does not match kind ${kind}`);
  }
  const text = decodeUtf8(bytes);
  if (text === null) return reject('not BOM-free UTF-8');
  if (kind === FileRecordKind.ReplayLog) return recognizeReplayLog(text);
  if (kind === FileRecordKind.VaultBundle) return recognizeVaultBundle(text);
  const parsed = parseJson(text);
  if (!parsed) return reject('not JSON');
  return kind === FileRecordKind.ReplayIndex
    ? recognizeReplayIndex(filePath, parsed.value)
    : recognizeSnapshot(parsed.value);
}
