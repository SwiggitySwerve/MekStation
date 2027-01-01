/**
 * The climate table is loaded by pages that draw no map, so it must not bring
 * the generator's shapes or the movement rules with it.
 */
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const SRC = resolve(__dirname, '../../../..');
const FOLDER = resolve(__dirname, '..');

/** The file an import names; nothing for a package. */
function fileOf(from: string, name: string): string | undefined {
  if (!/^(\.|@\/)/.test(name)) return undefined;
  const base = name.startsWith('@/')
    ? join(SRC, name.slice(2))
    : resolve(dirname(from), name);
  const found = [`${base}.ts`, join(base, 'index.ts')].find(existsSync);
  if (!found) throw new Error(`${from} imports ${name}, which is not found`);
  return found;
}

/** Every source file that loading `entry` loads; type imports load nothing. */
function loadedBy(entry: string, seen = new Set<string>()): Set<string> {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const imports =
    /^(?:import|export)\s+(?!type\b)(?:[^;']*?from\s+)?'([^']+)'/gm;
  for (const [, name] of Array.from(
    readFileSync(entry, 'utf8').matchAll(imports),
  )) {
    const file = fileOf(entry, name!);
    if (file) loadedBy(file, seen);
  }
  return seen;
}

it.each(['climate.ts', 'levels.ts'])(
  'loads no shape, ground or movement rule with %s',
  (file) => {
    const loaded = Array.from(loadedBy(join(FOLDER, file)), (path) =>
      relative(SRC, path),
    );
    expect(
      loaded.filter((path) =>
        /shapes|shapeTools|ground\.ts|cover\.ts|lake\.ts|water\.ts|movement/.test(
          path,
        ),
      ),
    ).toEqual([]);
  },
);
