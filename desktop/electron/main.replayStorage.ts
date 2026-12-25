import * as fs from 'fs/promises';
import * as path from 'path';

import { RESCUED_MATCHES_DIR } from './main.matchStorage';

/** The replay library's folder, below the server's REPLAY_LIBRARY_ROOT. */
export const REPLAYS_DIR = 'simulation-reports';

const INDEX_FILE = 'replay-index.json';
/** Lists the older recordings already copied, so a deleted one stays deleted. */
const HANDLED_FILE = 'older-replays-copied.json';

interface IIndexEntry {
  readonly id?: unknown;
  readonly path?: unknown;
}

/**
 * Copies replays that earlier versions saved in the install folder into the
 * library in userData, each one once: from the install folder itself, and from
 * the copies the Windows installer made of it (installer/preserve-matches.nsh).
 * The originals and replays already in the library are never changed. A failure
 * is only logged, and what was not copied is tried again on the next launch.
 * Call it only while no server runs.
 */
export async function adoptOlderReplays(
  userDataPath: string,
  installedServerDir: string,
): Promise<void> {
  try {
    const rescued = (await fs.readdir(userDataPath))
      .filter((name) => name.startsWith(RESCUED_MATCHES_DIR))
      .filter((name) => !name.endsWith('.partial'))
      .map((name) => path.join(userDataPath, name));
    for (const home of [...rescued, installedServerDir]) {
      await adoptFrom(
        path.join(home, REPLAYS_DIR),
        path.join(userDataPath, REPLAYS_DIR),
      );
    }
  } catch (error) {
    console.error('Could not copy older replays:', error);
  }
}

async function adoptFrom(source: string, library: string): Promise<void> {
  const handledFile = path.join(library, HANDLED_FILE);
  const handled = new Set((await readList(handledFile)).map(String));
  const taken = new Map<string, string>();
  for (const name of await recordings(source)) {
    const { size, mtimeMs } = await fs.stat(path.join(source, name));
    const stamp = `${name} ${size}@${mtimeMs}`;
    if (handled.has(stamp)) continue;
    try {
      await copyVerified(path.join(source, name), path.join(library, name));
      taken.set(name, stamp);
    } catch (error) {
      console.error(`Could not copy the replay ${name}:`, error);
    }
  }
  if (taken.size === 0) return;

  const older = (await readList(path.join(source, INDEX_FILE)).catch(
    (error: unknown) => {
      console.error(`Unreadable replay index in ${source}:`, error);
      return [];
    },
  )) as IIndexEntry[];
  const indexFile = path.join(library, INDEX_FILE);
  const current = (await readList(indexFile)) as IIndexEntry[];
  const known = new Set(current.map(({ id }) => id));
  const added = older.filter(
    (entry) => taken.has(String(entry.path)) && !known.has(entry.id),
  );
  // Without an index the server lists the recordings it finds on disk.
  if (added.length > 0) await writeList(indexFile, [...current, ...added]);
  await writeList(handledFile, [...handled, ...taken.values()]);
  console.log(`Copied ${taken.size} older replays from ${source}`);
}

/** Recordings below a library folder, named as the index names them. */
async function recordings(library: string): Promise<string[]> {
  const names = await fs
    .readdir(library, { recursive: true })
    .catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return [];
      throw error;
    });
  return names
    .filter((name) => name.endsWith('.jsonl'))
    .map((name) => name.split(path.sep).join('/'))
    .sort();
}

/**
 * Copies a file and compares the copy before it gets its name. A file already
 * there is left as it is.
 */
async function copyVerified(source: string, target: string): Promise<void> {
  if (await fs.stat(target).catch(() => null)) return;
  const staged = `${target}.tmp`;
  await fs.mkdir(path.dirname(target), { recursive: true });
  try {
    // Not copyFile: it would also copy a read-only mark.
    const bytes = await fs.readFile(source);
    await fs.writeFile(staged, bytes, { flush: true });
    if (!(await fs.readFile(staged)).equals(bytes)) {
      throw new Error('the copy differs from the original');
    }
    await fs.rename(staged, target);
  } finally {
    await fs.rm(staged, { force: true });
  }
}

/** A JSON array, empty when the file does not exist. */
async function readList(file: string): Promise<unknown[]> {
  let text: string;
  try {
    text = await fs.readFile(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
  const list: unknown = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error(`${file} is not a list`);
  return list;
}

async function writeList(
  file: string,
  list: readonly unknown[],
): Promise<void> {
  await fs.writeFile(`${file}.tmp`, `${JSON.stringify(list, null, 2)}\n`);
  await fs.rename(`${file}.tmp`, file);
}
