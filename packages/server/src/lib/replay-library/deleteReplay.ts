/**
 * Removes one replay from the Replay Library: its recording and its entry in
 * `replay-index.json`. The backfill scan lists what is on disk, so a removed
 * recording does not come back.
 */
import { promises as fs } from 'node:fs';
import path from 'node:path';

import { ReplaySource } from '@/types/gameplay';

import { removeManifestEntry } from './index-writer';
import { replayLibraryRoot } from './libraryRoot';

/** A replay id is a plain file name: no dot, slash or backslash. */
const REPLAY_ID_PATTERN = /^[A-Za-z0-9_-]+$/;

/** Whether `value` can name a recording inside its library folder. */
export function isReplayId(value: unknown): value is string {
  return typeof value === 'string' && REPLAY_ID_PATTERN.test(value);
}

/** Deletes one file; false when it was not there. */
async function unlinkIfPresent(file: string): Promise<boolean> {
  try {
    await fs.unlink(file);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

/**
 * Where a recording of this id can lie under `root`: the folder of each source
 * asked for and, for swarm runs, the old `games/<run>/` folders. Built from
 * the id, the source names and the folder listing only, never from an index
 * entry's stored path.
 */
async function recordingFiles(
  root: string,
  gameId: string,
  sources: readonly ReplaySource[],
): Promise<readonly string[]> {
  const folders: string[] = [...sources];
  if (sources.includes(ReplaySource.Swarm)) {
    try {
      const runs = await fs.readdir(path.join(root, 'games'), {
        withFileTypes: true,
      });
      for (const run of runs)
        if (run.isDirectory()) folders.push(path.join('games', run.name));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
    }
  }
  return folders.map((folder) => path.join(root, folder, `${gameId}.jsonl`));
}

/**
 * Deletes the replay with this id, of one source or of any. True when a
 * recording or an index entry was removed; false for an unknown or unusable
 * id. Throws when a file cannot be removed or the index cannot be rewritten.
 */
export async function deleteReplay(
  gameId: string,
  options: { readonly cwd?: string; readonly source?: ReplaySource } = {},
): Promise<boolean> {
  const { cwd, source } = options;
  const sources = Object.values(ReplaySource);
  if (!isReplayId(gameId) || (source && !sources.includes(source)))
    return false;
  const root = path.resolve(replayLibraryRoot(cwd), 'simulation-reports');
  return removeManifestEntry(
    (entry) =>
      entry.id === gameId && (!source || entry.replaySource === source),
    async () => {
      let removed = false;
      for (const file of await recordingFiles(
        root,
        gameId,
        source ? [source] : sources,
      ))
        removed = (await unlinkIfPresent(file)) || removed;
      return removed;
    },
    { cwd },
  );
}
