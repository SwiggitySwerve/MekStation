/** A disposable shortcut for startup. A lost, damaged or outdated entry
 * falls back to the same streamed hash as a developer's full check. */
import { lstat, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import {
  checkPresent,
  nodeDiskIo,
  writeAtomic,
  type IPresentCheck,
} from './disk';

interface IStamp {
  readonly time: number;
  readonly digest: string;
}

export async function inventory(dest: string) {
  const path = join(dest, 'verified.json');
  let stamps = new Map<string, IStamp>();
  try {
    const raw: unknown = JSON.parse(await readFile(path, 'utf8'));
    if (Array.isArray(raw)) stamps = new Map(raw);
  } catch {
    /* Missing or invalid cache: hash the files themselves. */
  }
  let changed = false;
  const check = async (
    items: readonly IPresentCheck[],
    full = false,
    signal?: AbortSignal,
  ) => {
    const expectedHashes = new Map(
      items.map((item) => [item.path, item.digest.sha256]),
    );
    const times = new Map<string, number>();
    return checkPresent(items, 2, {
      async stat(file) {
        signal?.throwIfAborted();
        const info = await lstat(file);
        times.set(file, info.mtimeMs);
        return info;
      },
      async hash(file) {
        const key = relative(dest, file);
        const time = times.get(file)!;
        const hit = stamps.get(key);
        const expected = expectedHashes.get(file);
        if (!full && hit?.time === time && hit.digest === expected)
          return hit.digest;
        const digest = await nodeDiskIo.hash(file);
        stamps.set(key, { time, digest });
        changed = true;
        return digest;
      },
    });
  };
  return {
    check,
    async save() {
      if (changed) {
        try {
          await writeAtomic(path, Buffer.from(JSON.stringify([...stamps])));
          changed = false;
        } catch {
          // A full disk must not block startup or Remove. Retry on the next save.
        }
      }
    },
    reset() {
      stamps.clear();
      changed = false;
    },
  };
}
