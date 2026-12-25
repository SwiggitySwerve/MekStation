/**
 * Central replay index writer. Atomically appends a single
 * `IReplayManifestEntry` to `simulation-reports/replay-index.json`, creating
 * the file if absent.
 *
 * Atomicity:
 *   - Write the full new array to a temp file `replay-index.json.tmp-<ts>-<rand>`
 *   - `fs.rename` the temp into place (POSIX rename is atomic; Windows is
 *     mostly atomic and throws on collisions instead of silently corrupting,
 *     which is acceptable for this use case)
 *   - The temp filename includes a high-resolution timestamp + crypto-random
 *     suffix so concurrent appends from the same process cannot collide on
 *     the temp path
 *
 * Concurrency:
 *   - Read-modify-write is serialized via a per-file in-memory mutex so
 *     concurrent `appendManifestEntry` calls produce both entries (no
 *     last-writer-wins). The mutex is a `Promise<void>` chain stored in a
 *     module-level `Map` keyed by absolute path. Cross-process safety is
 *     out of scope — the swarm runner and quick-game persistence both run
 *     in the same Node process.
 *
 * PR 2 is Node-only; PR 5 will introduce env-aware abstraction for browser builds.
 */

import { randomBytes } from 'node:crypto';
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
function resolveIndexPath(cwd?: string): string {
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
const writeQueues: Map<string, Promise<void>> = new Map();

/**
 * Runs `task` after any previously-queued task for the same `key` completes.
 * The queue stores the tail Promise; we install a new tail that resolves
 * after `task` settles. Failures unwind the queue without leaving the slot
 * "stuck" — the next caller starts from a resolved state.
 */
async function runSerialized<T>(
  key: string,
  task: () => Promise<T>,
): Promise<T> {
  const previous = writeQueues.get(key) ?? Promise.resolve();
  let release: (() => void) | undefined;
  const next = new Promise<void>((resolve) => {
    release = resolve;
  });
  writeQueues.set(
    key,
    previous.then(() => next),
  );

  try {
    await previous;
    return await task();
  } finally {
    release?.();
    // If we are the current tail, clear the slot so the map does not grow
    // unbounded on long-running processes.
    if (writeQueues.get(key) === previous.then(() => next)) {
      writeQueues.delete(key);
    }
  }
}

/**
 * Reads the existing manifest array from `indexPath`. When the file does not
 * exist, returns what a scan of the logs beside it finds, so the write that
 * creates the file lists the games already on disk. Other read or parse errors
 * propagate.
 */
async function readExistingManifest(
  indexPath: string,
): Promise<IReplayManifestEntry[]> {
  let raw: string;
  try {
    raw = await fs.readFile(indexPath, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      // Loaded on demand, as the reader does.
      const { scanReplayDirectory } = await import('./backfill-scan');
      const cwd = path.dirname(path.dirname(indexPath));
      return [...(await scanReplayDirectory({ cwd }))];
    }
    throw err;
  }

  const parsed = JSON.parse(raw) as unknown;
  if (!Array.isArray(parsed)) {
    throw new Error(
      `[replay-library] replay-index.json is malformed — expected JSON array, got ${typeof parsed}`,
    );
  }
  // Cast is safe at write time — the writer only ever round-trips entries it
  // (or another writer in the same partition layout) produced. The reader is
  // responsible for forward-compat filtering.
  return parsed as IReplayManifestEntry[];
}

/**
 * Generates a unique temp-file suffix for the atomic write. Format:
 * `<unix-ms>-<8-hex-crypto-random>`. The random suffix is the load-bearing
 * part — concurrent appends in the same millisecond would otherwise collide.
 */
function makeTempSuffix(): string {
  const ts = Date.now();
  const rand = randomBytes(4).toString('hex');
  return `${ts}-${rand}`;
}

/**
 * Atomically appends a single new `IReplayManifestEntry` to the central
 * replay index. Creates the index file (and its parent directory) when
 * absent. Concurrent calls in the same process are serialized so no entry
 * is lost.
 *
 * Atomicity guarantees:
 *   - On success: the index file at `indexPath` reflects all prior entries
 *     plus the new one
 *   - On rename failure (or any prior step throwing): the original index
 *     file is untouched. A temp file may be left behind for cleanup, but
 *     the reader's load path will not pick it up because the reader only
 *     reads `replay-index.json` (the unsuffixed name)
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
    // Dedup by `entry.id` with last-write-wins semantics. Re-running a swarm
    // matrix with the same seeds (or a quick-game whose persister POSTs the
    // same gameId twice) produces an entry with an ID the index already
    // knows about; without dedup the index accumulates copies and downstream
    // React renders crash with "Encountered two children with the same key".
    // The on-disk jsonl at `entry.path` is overwritten on re-run, so the
    // newer manifest entry is the source of truth. PT-101.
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
  // Atomic write: temp file + rename. The temp filename is colocated with
  // the index so the rename is on the same filesystem (cross-fs renames
  // would not be atomic).
  const tempPath = `${indexPath}.tmp-${makeTempSuffix()}`;
  const serialized = `${JSON.stringify(entries, null, 2)}\n`;

  await fs.writeFile(tempPath, serialized, 'utf8');
  try {
    await fs.rename(tempPath, indexPath);
  } catch (err) {
    // Rename failed — best-effort cleanup of the temp file so a long-lived
    // process does not accumulate orphans. The original index is untouched
    // (rename is the only mutation of the canonical name) so callers can
    // safely retry.
    try {
      await fs.unlink(tempPath);
    } catch {
      // Swallow cleanup failure — the original error is the meaningful one.
    }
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
      if (entry?.bvTotal !== 0 || entry.bvTotalRecorded === true) {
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
