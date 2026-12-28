/** Build in a private sibling directory before replacing a dedicated pack.
 */
import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';

import { isModelFileName } from './fetch/bundle';

export type Save = (name: string, data: Buffer) => void;

export function checkPack(root: string): Save {
  return (name, data) => {
    checkName(name);
    if (!data.equals(readFileSync(join(root, name))))
      throw Error('Stale miniature file ' + name);
  };
}

function checkName(name: string) {
  if (name !== 'manifest.json' && !isModelFileName(name))
    throw Error('Invalid miniature filename ' + name);
}

function checkDestination(root: string, names: ReadonlySet<string>) {
  if (!lstatSync(root).isDirectory())
    throw Error('Expected a dedicated miniature pack directory at ' + root);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile() || !names.has(entry.name))
      throw Error('Unmanaged file in miniature output: ' + entry.name);
  }
}

/** Adds files to a folder, or replaces them there, only after `produce` has
 * made all of them. Until then they wait in a private sibling directory, so a
 * `produce` which fails leaves the folder as it was. They then move in one by
 * one, in the order saved, with nothing to undo a move which fails. */
export async function addToPack<T>(
  root: string,
  produce: (save: Save) => Promise<T>,
): Promise<T> {
  const path = resolve(root);
  mkdirSync(dirname(path), { recursive: true });
  const work = mkdtempSync(join(dirname(path), '.miniatures-'));
  const names: string[] = [];
  try {
    const result = await produce((name, data) => {
      checkName(name);
      writeFileSync(join(work, name), data, { flag: 'wx' });
      names.push(name);
    });
    mkdirSync(path, { recursive: true });
    for (const name of names) renameSync(join(work, name), join(path, name));
    return result;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}

export async function writePack<T>(
  root: string,
  produce: (save: Save) => Promise<T>,
): Promise<T> {
  const path = resolve(root);
  if (dirname(path) === path)
    throw Error('Refusing to replace a filesystem root');
  mkdirSync(dirname(path), { recursive: true });
  const parent = realpathSync(dirname(path));
  const destination = join(parent, basename(path));
  const work = mkdtempSync(join(parent, '.miniatures-'));
  const ready = join(work, 'ready');
  const previous = join(work, 'previous');
  const names = new Set<string>();
  let preserve = false;
  try {
    mkdirSync(ready);
    const result = await produce((name, data) => {
      checkName(name);
      const file = join(ready, name);
      writeFileSync(file, data, { flag: 'wx' });
      if (!readFileSync(file).equals(data))
        throw Error('Miniature write verification failed: ' + name);
      names.add(name);
    });
    if (!names.has('manifest.json')) throw Error('Missing miniature manifest');
    const replacing = existsSync(destination);
    if (replacing) {
      checkDestination(destination, names);
      renameSync(destination, previous);
    }
    try {
      renameSync(ready, destination);
    } catch (error) {
      if (replacing) {
        try {
          renameSync(previous, destination);
        } catch (rollback) {
          preserve = true;
          throw new AggregateError(
            [error, rollback],
            'Could not restore miniature directory. Original retained at ' +
              previous,
          );
        }
      }
      throw error;
    }
    return result;
  } finally {
    // A failed rollback leaves the original available for manual recovery.
    if (!preserve && dirname(work) === parent && realpathSync(work) === work)
      rmSync(work, { recursive: true, force: true });
  }
}
