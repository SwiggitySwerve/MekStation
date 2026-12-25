/**
 * Copies the replays of a container from before replays were saved in the data
 * volume into that volume. Run it in the old container, before it is replaced:
 *
 *   docker exec -i mekstation node --input-type=module - < scripts/docker/keep-replays.mjs
 *
 * It runs on the old image, so it uses nothing but Node. The originals and
 * replays already in the volume are never changed, and it can run again.
 */
import {
  copyFile,
  mkdir,
  readdir,
  readFile,
  rename,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

const OLD = resolve('simulation-reports');
const LIBRARY = resolve('data/simulation-reports');
const INDEX = 'replay-index.json';

/** `none` when the file or folder does not exist; other errors stop the run. */
async function orNone(reading, none) {
  try {
    return await reading;
  } catch (error) {
    if (error.code === 'ENOENT') return none;
    throw error;
  }
}

const readIndex = async (folder) =>
  JSON.parse(await orNone(readFile(join(folder, INDEX), 'utf8'), '[]'));

const recordings = (await orNone(readdir(OLD, { recursive: true }), [])).filter(
  (name) => name.endsWith('.jsonl'),
);
const [older, current] = [await readIndex(OLD), await readIndex(LIBRARY)];

let copied = 0;
for (const name of recordings) {
  const target = join(LIBRARY, name);
  await mkdir(dirname(target), { recursive: true });
  const staged = `${target}.tmp`;
  if ((await orNone(readFile(target), null)) !== null) continue;
  await copyFile(join(OLD, name), staged);
  await rename(staged, target);
  copied += 1;
}

// The library lists what its index names, or every file when it has no index.
const known = new Set(current.map(({ id }) => id));
const added = older.filter(
  ({ id, path }) => !known.has(id) && recordings.includes(path),
);
if (added.length > 0) {
  const index = join(LIBRARY, INDEX);
  await writeFile(
    `${index}.tmp`,
    `${JSON.stringify([...current, ...added], null, 2)}\n`,
  );
  await rename(`${index}.tmp`, index);
}
console.log(`Copied ${copied} of ${recordings.length} replays to ${LIBRARY}`);
