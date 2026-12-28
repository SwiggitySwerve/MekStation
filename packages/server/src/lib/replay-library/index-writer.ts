/** Writes the replay index: through a temporary file, one writer at a time per index. Other processes are not held back. */

import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import path from 'node:path';

import type {
  IEncounterReplayManifestEntry,
  IQuickReplayManifestEntry,
  IReplayManifestEntry,
} from '@/lib/replay-library/types';

import {
  isPlaceholderSummary,
  recordedForceSummaries,
} from '@/lib/replay-library/forceSummary';
import { ReplaySource } from '@/types/gameplay';

import { replayLibraryRoot } from './libraryRoot';
import {
  readRecordedBv,
  readRecordedOpening,
  readRecordedTurns,
} from './recordedBv';

/**
 * Options for the writer. `cwd` lets tests inject a tmpdir without polluting
 * the real `simulation-reports/`.
 */
export interface IAppendManifestEntryOptions {
  /** Override `process.cwd()` for the index path resolution. */
  readonly cwd?: string;
}

/**
 * Resolves the absolute path to `simulation-reports/replay-index.json` rooted
 * at the supplied `cwd` (or `replayLibraryRoot()` when omitted).
 */
export function resolveIndexPath(cwd?: string): string {
  return path.resolve(
    replayLibraryRoot(cwd),
    'simulation-reports',
    'replay-index.json',
  );
}

// ---------------------------------------------------------------------------
// Per-path mutex — serializes read-modify-write across concurrent callers in
// the same Node process. Map key is the absolute index path so two different
// `cwd`s in tests do not block each other.
// ---------------------------------------------------------------------------
const writeQueues = new Map<string, Promise<unknown>>();

/** Runs `task` once the tasks queued before it for `key` have finished, failed or not. */
function runSerialized<T>(key: string, task: () => Promise<T>): Promise<T> {
  const run = (writeQueues.get(key) ?? Promise.resolve()).then(task);
  writeQueues.set(
    key,
    run.catch(() => undefined),
  );
  return run;
}

/** The entries stored at `indexPath`, or null when there is no index file. */
export async function readStoredIndex(
  indexPath: string,
): Promise<unknown[] | null> {
  let raw: string;
  try {
    raw = await fs.readFile(indexPath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw err;
  }
  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error(
      `[replay-library] replay-index.json is malformed — expected JSON array, got ${typeof parsed}`,
    );
  }
  return parsed;
}

/**
 * The stored entries. When the file does not exist, returns what a scan of the
 * logs beside it finds, so the write that creates the file lists the games
 * already on disk.
 */
async function readExistingManifest(
  indexPath: string,
): Promise<IReplayManifestEntry[]> {
  const stored = await readStoredIndex(indexPath);
  if (stored === null) {
    // Loaded on demand, as the reader does.
    const { scanReplayDirectory } = await import('./backfill-scan');
    const cwd = path.dirname(path.dirname(indexPath));
    return [...(await scanReplayDirectory({ cwd }))];
  }
  // Cast is safe at write time — the writer only ever round-trips entries it
  // (or another writer in the same partition layout) produced. The reader is
  // responsible for forward-compat filtering.
  return stored as IReplayManifestEntry[];
}

/**
 * Adds `entry` to the index in place of an older one with the same id. The
 * original index is untouched when any step fails.
 */
export async function appendManifestEntry(
  entry: IReplayManifestEntry,
  options: IAppendManifestEntryOptions = {},
): Promise<void> {
  const indexPath = resolveIndexPath(options.cwd);

  await runSerialized(indexPath, async () => {
    // Ensure the parent `simulation-reports/` directory exists; the writer
    // is the first surface that materializes it on a fresh checkout.
    await fs.mkdir(path.dirname(indexPath), { recursive: true });

    const existing = await readExistingManifest(indexPath);
    // A game saved again overwrites its recording, so the new entry replaces the old.
    const filtered = existing.filter(
      (existingEntry) => existingEntry.id !== entry.id,
    );
    const next: IReplayManifestEntry[] = [...filtered, entry];

    await writeManifest(indexPath, next);
  });
}

async function writeManifest(
  indexPath: string,
  entries: readonly IReplayManifestEntry[],
): Promise<void> {
  // Beside the index, so the rename stays on one filesystem and is atomic.
  const tempPath = `${indexPath}.tmp-${randomUUID()}`;
  const serialized = `${JSON.stringify(entries, null, 2)}\n`;

  await fs.writeFile(tempPath, serialized, 'utf8');
  try {
    await fs.rename(tempPath, indexPath);
  } catch (err) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    throw err;
  }
}

/** Fill missing quick-replay summaries against the latest serialized index. */
export async function repairQuickManifestMetadata(
  candidate: Pick<IQuickReplayManifestEntry, 'id' | 'turns' | 'bvTotal'>,
  options: IAppendManifestEntryOptions = {},
): Promise<IQuickReplayManifestEntry> {
  const indexPath = resolveIndexPath(options.cwd);
  return runSerialized(indexPath, async () => {
    const entries = await readExistingManifest(indexPath);
    const prior = entries.find((entry) => entry.id === candidate.id);
    if (!prior || prior.replaySource !== ReplaySource.Quick) {
      throw new Error(
        'Quick replay metadata repair requires an existing quick entry',
      );
    }
    const repaired: IQuickReplayManifestEntry = {
      ...prior,
      turns:
        prior.turns === 0 && candidate.turns > 0
          ? candidate.turns
          : prior.turns,
      bvTotal:
        prior.bvTotal === 0 || prior.bvTotal === null
          ? (candidate.bvTotal ?? (prior.bvTotalRecorded ? 0 : null))
          : prior.bvTotal,
    };
    if (repaired.turns !== prior.turns || repaired.bvTotal !== prior.bvTotal) {
      await writeManifest(
        indexPath,
        entries.map((entry) => (entry === prior ? repaired : entry)),
      );
    }
    return repaired;
  });
}

const RECOGNIZED_REPLAY_SOURCES: ReadonlySet<string> = new Set(
  Object.values(ReplaySource),
);

/** Whether this build knows the entry's source. */
export function hasRecognizedReplaySource(
  candidate: unknown,
): candidate is IReplayManifestEntry {
  if (typeof candidate !== 'object' || candidate === null) return false;
  const source = (candidate as { replaySource?: unknown }).replaySource;
  return typeof source === 'string' && RECOGNIZED_REPLAY_SOURCES.has(source);
}

/** Campaign battles were listed with 0 turns until December 2026. */
export function lacksTurns(entry: IReplayManifestEntry | undefined): boolean {
  return entry?.replaySource === ReplaySource.Encounter && entry.turns === 0;
}

/** Co-op missions were listed as "(missing force) vs (no opponent)". */
export function lacksForces(
  entry: IReplayManifestEntry | undefined,
): entry is IEncounterReplayManifestEntry {
  return (
    entry?.replaySource === ReplaySource.Encounter &&
    (isPlaceholderSummary(entry.playerForceSummary) ||
      isPlaceholderSummary(entry.opponentSummary))
  );
}

/** One-time repair of legacy zero sentinels and placeholder texts. Only the derived index is written. */
export async function repairStoredManifest(
  options: IAppendManifestEntryOptions = {},
): Promise<readonly IReplayManifestEntry[]> {
  const indexPath = resolveIndexPath(options.cwd);
  return runSerialized(indexPath, async () => {
    const entries = await readExistingManifest(indexPath);
    let changed = false;
    const repaired: IReplayManifestEntry[] = [];
    for (const stored of entries) {
      let entry = stored;
      if (lacksTurns(stored) && typeof stored.path === 'string') {
        const turns = await readRecordedTurns(
          path.dirname(indexPath),
          stored.path,
        );
        if (turns > 0) {
          entry = { ...stored, turns };
          changed = true;
        }
      }
      if (lacksForces(entry)) {
        const opening =
          typeof entry.path === 'string'
            ? await readRecordedOpening(path.dirname(indexPath), entry.path)
            : null;
        entry = { ...entry, ...recordedForceSummaries(opening, entry) };
        changed = true;
      }
      // An entry of a newer version is written back as it was read.
      if (
        !hasRecognizedReplaySource(entry) ||
        entry.bvTotal !== 0 ||
        entry.bvTotalRecorded === true
      ) {
        repaired.push(entry);
        continue;
      }
      const bvTotal =
        typeof entry.path === 'string'
          ? await readRecordedBv(path.dirname(indexPath), entry.path)
          : null;
      repaired.push({
        ...entry,
        bvTotal,
        ...(bvTotal === 0 ? { bvTotalRecorded: true as const } : {}),
      });
      changed = true;
    }
    if (changed) await writeManifest(indexPath, repaired);
    return repaired;
  });
}

/**
 * Runs `removeRecordings`, then drops the index entries `matches` picks, as one
 * step in the same queue as the appends. A missing index is left missing, so
 * the backfill scan still lists the other recordings. True when a recording or
 * an entry was removed.
 */
export async function removeManifestEntry(
  matches: (entry: IReplayManifestEntry) => boolean,
  removeRecordings: () => Promise<boolean>,
  options: IAppendManifestEntryOptions = {},
): Promise<boolean> {
  const indexPath = resolveIndexPath(options.cwd);
  return runSerialized(indexPath, async () => {
    const removedRecording = await removeRecordings();
    const entries = await readExistingManifest(indexPath);
    const kept = entries.filter((entry) => !matches(entry));
    if (kept.length === entries.length) return removedRecording;
    await writeManifest(indexPath, kept);
    return true;
  });
}
