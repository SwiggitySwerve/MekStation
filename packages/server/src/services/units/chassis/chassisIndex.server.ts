import { readFile, stat } from 'node:fs/promises';
import { join } from 'node:path';

import type { IChassisIndex } from '@/types/unit/ChassisIndex';

import { buildChassisIndex } from '@/services/units/chassis/chassisIndex';

/** The last index built, with the file version it was built from. */
let built: { readonly version: string; readonly index: IChassisIndex } | null =
  null;

/**
 * The chassis index of the shipped BattleMech catalog. Parsing and grouping the
 * catalog happens once per file version (path, size and modification time);
 * a changed file is read again, and a failed read is never remembered.
 */
export async function loadChassisIndex(): Promise<IChassisIndex> {
  const file = join(
    process.cwd(),
    'public',
    'data',
    'units',
    'battlemechs',
    'index.json',
  );
  const { mtimeMs, size } = await stat(file);
  const version = `${file}|${size}|${mtimeMs}`;
  if (built?.version === version) return built.index;
  const source: unknown = JSON.parse(await readFile(file, 'utf8'));
  const index = buildChassisIndex(source);
  built = { version, index };
  return index;
}
