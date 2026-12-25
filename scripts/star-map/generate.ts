/**
 * Writes the star map from MegaMek's data repository (mm-data):
 *
 *   npm run star-map:generate -- --source <mm-data checkout> [--check]
 *
 * The checkout must be at the mm-data commit in `goalPins`. `--check` writes
 * nothing and fails when the committed file differs.
 */
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { parse } from 'yaml';

import type { IStarMapFile } from '../../packages/play/src/lib/starmap/starMapFile';

import {
  buildStarMap,
  type ISourceDiplomacy,
  type ISourceFaction,
  type ISourceSystem,
} from './build-star-map';

const REPO = path.resolve(__dirname, '../..');
const OUTPUT = path.join(
  REPO,
  'packages/play/src/lib/starmap/seed/star-map.json',
);

function readYaml<T>(file: string): T {
  // MegaMek reads YAML 1.1.
  return parse(readFileSync(file, 'utf8'), { schema: 'yaml-1.1' }) as T;
}

function readFolder<T>(folder: string): readonly T[] {
  return readdirSync(folder)
    .filter((name) => name.endsWith('.yml'))
    .sort()
    .map((name) => readYaml<T>(path.join(folder, name)));
}

/** The licence notice every source file starts with. */
function noticeOf(file: string): readonly string[] {
  const lines = readFileSync(file, 'utf8').split('\n');
  return lines
    .slice(
      0,
      lines.findIndex((line) => !line.startsWith('#')),
    )
    .map((line) => line.replace(/^# ?/, '').trimEnd());
}

/** One system on each line, so that a new version shows what changed. */
function format(map: IStarMapFile): string {
  const fields = Object.entries(map).map(([key, value]) =>
    Array.isArray(value)
      ? `${JSON.stringify(key)}: [\n${value.map((row) => JSON.stringify(row)).join(',\n')}\n]`
      : `${JSON.stringify(key)}: ${JSON.stringify(value)}`,
  );
  return `{\n${fields.join(',\n')}\n}\n`;
}

function main(): void {
  const { values } = parseArgs({
    options: { source: { type: 'string' }, check: { type: 'boolean' } },
  });
  if (!values.source) throw new Error('Name the mm-data checkout: --source');
  const pin = readYaml<{ goalPins: Record<string, string> }>(
    path.join(REPO, 'config/reference-policy/derivation.json'),
  ).goalPins['mm-data'];
  const commit = execFileSync(
    'git',
    ['-C', values.source, 'rev-parse', 'HEAD'],
    { encoding: 'utf8' },
  ).trim();
  if (commit !== pin) {
    throw new Error(`${values.source} is at ${commit}; the pin is ${pin}`);
  }
  const universe = path.join(values.source, 'data/universe');
  const systems = path.join(universe, 'planetary_systems');
  const text = format(
    buildStarMap({
      commit,
      notice: noticeOf(path.join(systems, 'canon_systems/Terra.yml')),
      factions: readFolder<ISourceFaction>(path.join(universe, 'factions')),
      diplomacy: readFolder<ISourceDiplomacy>(
        path.join(universe, 'factionDiplomacy'),
      ),
      worlds: readFolder<ISourceSystem>(path.join(systems, 'canon_systems')),
      jumpPoints: readFolder<ISourceSystem>(
        path.join(systems, 'connector_systems'),
      ),
    }),
  );
  if (values.check) {
    if (readFileSync(OUTPUT, 'utf8') !== text) {
      throw new Error('The star map differs from its source. Generate it.');
    }
    process.stdout.write('The star map matches its source.\n');
    return;
  }
  writeFileSync(OUTPUT, text);
  process.stdout.write(`Wrote ${OUTPUT}\n`);
}

main();
