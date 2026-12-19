/** Build in a private sibling directory before replacing a dedicated pack.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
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

import {
  assetFile,
  mountPartFile,
  type MiniatureFile,
  type MountPartFile,
} from '@/components/gameplay/miniatureAssets/pack';

const MODEL_KINDS: readonly MiniatureFile[] = ['board', 'studio', 'thumbnail'];
const MOUNT_PART_KINDS: readonly MountPartFile[] = [
  'board',
  'studio',
  'boardPieces',
  'studioPieces',
];

export type Save = (name: string, data: Buffer) => void;

export function checkPack(root: string): Save {
  return (name, data) => {
    checkName(name);
    if (!data.equals(readFileSync(join(root, name))))
      throw Error('Stale miniature file ' + name);
  };
}

function checkName(name: string) {
  if (name === 'manifest.json') return;
  const id = name.split('.')[0];
  const valid =
    MODEL_KINDS.some((kind) => {
      try {
        return assetFile(id, kind) === name;
      } catch {
        return false;
      }
    }) ||
    MOUNT_PART_KINDS.some((kind) => {
      try {
        return mountPartFile(id, kind) === name;
      } catch {
        return false;
      }
    });
  if (!valid) throw Error('Invalid miniature filename ' + name);
}

function checkDestination(root: string, names: ReadonlySet<string>) {
  if (!lstatSync(root).isDirectory())
    throw Error('Expected a dedicated miniature pack directory at ' + root);
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    if (!entry.isFile() || !names.has(entry.name))
      throw Error('Unmanaged file in miniature output: ' + entry.name);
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
