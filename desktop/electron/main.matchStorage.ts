import * as fs from 'fs/promises';
import * as path from 'path';

/** The multiplayer match database; the server's own default file name. */
export const MATCH_DB_FILE = 'multiplayer-matches.db';

/**
 * Folder in userData where the Windows installer puts matches it copied out of
 * the install folder before removing the old version. Keep in step with
 * installer/preserve-matches.nsh.
 */
export const RESCUED_MATCHES_DIR = 'pre-update-matches';

const SIDECARS = ['-wal', '-shm'] as const;
const STAGED = '.tmp';

/**
 * Returns the match database the server should open. When `targetPath` does not
 * exist yet, the first of `sourceDirs` holding a match database is copied to it.
 * An existing target is never touched and sources are never changed. If the copy
 * fails, the source path is returned, so the matches stay in use where they are
 * and the next launch tries again. Call it only while no server is running.
 */
export async function adoptSavedMatches(
  targetPath: string,
  sourceDirs: readonly string[],
): Promise<string> {
  if (await fileStamp(targetPath)) return targetPath;
  for (const dir of sourceDirs) {
    const source = path.join(dir, MATCH_DB_FILE);
    if (!(await fileStamp(source))) continue;
    try {
      await copyDatabase(source, targetPath);
      console.log(`Copied saved matches from ${source} to ${targetPath}`);
      return targetPath;
    } catch (error) {
      console.error(`Could not copy saved matches; using ${source}:`, error);
      return source;
    }
  }
  return targetPath;
}

/**
 * Copies a closed SQLite database with its sidecars. Every file is staged and
 * flushed first; the main file is renamed into place last, so an interrupted
 * copy leaves no target database and is redone from the start.
 */
async function copyDatabase(source: string, target: string): Promise<void> {
  const suffixes = [...SIDECARS, ''];
  const stamps = () =>
    Promise.all(suffixes.map((suffix) => fileStamp(source + suffix)));
  try {
    const before = await stamps();
    for (const [index, suffix] of suffixes.entries()) {
      if (!before[index]) continue;
      const staged = target + suffix + STAGED;
      await fs.copyFile(source + suffix, staged);
      const handle = await fs.open(staged, 'r+');
      try {
        await handle.sync();
      } finally {
        await handle.close();
      }
    }
    if ((await stamps()).join() !== before.join()) {
      throw new Error(`${source} changed while it was being copied`);
    }
    for (const [index, suffix] of suffixes.entries()) {
      // A sidecar without its database is a leftover; SQLite could replay a
      // stale -wal into the adopted file.
      if (before[index]) {
        await fs.rename(target + suffix + STAGED, target + suffix);
      } else {
        await fs.rm(target + suffix, { force: true });
      }
    }
  } finally {
    for (const suffix of suffixes) {
      await fs.rm(target + suffix + STAGED, { force: true });
    }
  }
}

/** Size and modification time, or null when the file does not exist. */
async function fileStamp(filePath: string): Promise<string | null> {
  try {
    const { size, mtimeMs } = await fs.stat(filePath);
    return `${size}@${mtimeMs}`;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
}
