/**
 * BattleMechs: MTF files, in folders by era and rules level.
 *
 * Their ids can come from an earlier catalog, because saved units and links
 * name them. Their index has no `unitType`.
 */
import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  openSync,
  readFileSync,
  readSync,
} from 'node:fs';
import path from 'node:path';

import type {
  Catalog,
  CatalogOptions,
  Family,
  Unit,
  Warn,
} from '../../catalog';
import type { JsonValue } from '../../json';
import type { SourceFile } from '../../source';

import { buildIndex } from '../../catalog';
import { writeJson } from '../../json';
import { SourceError } from '../../python-values';
import { readMtfLines, readSources } from '../../source';
import { convertMtf } from './unit';

const FOLDER = 'meks';

const ERA_FOLDERS: Readonly<Record<string, string | undefined>> = {
  EARLY_SPACEFLIGHT: '0-early-spaceflight',
  AGE_OF_WAR: '1-age-of-war',
  STAR_LEAGUE: '2-star-league',
  SUCCESSION_WARS: '3-succession-wars',
  CLAN_INVASION: '4-clan-invasion',
  CIVIL_WAR: '5-civil-war',
  DARK_AGE: '6-dark-age',
  ILCLAN: '7-ilclan',
};
/** The other level, UNOFFICIAL, has no folder and goes to `standard`. */
const LEVEL_FOLDERS: ReadonlySet<string> = new Set([
  'introductory',
  'standard',
  'advanced',
  'experimental',
]);

/** The file of a unit, relative to the family folder. */
export function unitFile(unit: Unit): string {
  const era = ERA_FOLDERS[String(unit.era)] ?? '99-unknown';
  const level = String(unit.rulesLevel).toLowerCase();
  const name = `${unit.chassis} ${unit.model}`.replace(/[/\\:*?"<>|]/g, '-');
  return `${era}/${LEVEL_FOLDERS.has(level) ? level : 'standard'}/${name}.json`;
}

/** A chassis and a model name one design. */
function designKey({ chassis, model }: Pick<Unit, 'chassis' | 'model'>) {
  return `${chassis}\0${model}`;
}

type Shipped = Pick<Unit, 'id' | 'chassis' | 'model'> & {
  readonly path?: string;
};

/** The ids of an earlier catalog by design. The unit file decides, not its index row. */
function readShippedIds(folder: string): ReadonlyMap<string, string> {
  const read = (file: string) => readFileSync(path.join(folder, file), 'utf8');
  const index: { readonly units: readonly Shipped[] } = JSON.parse(
    read('index.json'),
  );
  return new Map(
    index.units.map((row) => {
      const unit: Shipped =
        row.path === undefined ? row : JSON.parse(read(row.path));
      return [designKey(unit), unit.id];
    }),
  );
}

/** Gives a design its earlier id, and never the earlier id of another design. */
function keepIds(shipped: ReadonlyMap<string, string>): (unit: Unit) => Unit {
  const taken = new Set(shipped.values());
  return (unit) => {
    const key = designKey(unit);
    const id = shipped.get(key);
    if (id !== undefined) return { ...unit, id };
    if (!taken.has(unit.id)) return unit;
    const suffix = createHash('sha256').update(key).digest('hex').slice(0, 8);
    return { ...unit, id: `${unit.id}-${suffix}` };
  };
}

function endsWithNewline(file: string): boolean {
  let handle: number;
  try {
    handle = openSync(file, 'r');
  } catch {
    return false;
  }
  try {
    const { size } = fstatSync(handle);
    const last = Buffer.alloc(1);
    return size > 0 && readSync(handle, last, 0, 1, size - 1) === 1
      ? last.toString('latin1') === '\n'
      : false;
  } finally {
    closeSync(handle);
  }
}

function convert(source: SourceFile, warn: Warn): Unit | undefined {
  return convertMtf(readMtfLines(source), (message) =>
    warn(`${source.file}: ${message}`),
  );
}

function buildCatalog(options: CatalogOptions): Catalog {
  const { mekfiles, output, generatedAt, preserveIdsFrom, warn } = options;
  const finish = keepIds(
    preserveIdsFrom ? readShippedIds(preserveIdsFrom) : new Map(),
  );
  const errors: string[] = [];
  const units = new Map<string, Unit>();
  const ids = new Set<string>();
  for (const source of readSources(mekfiles, FOLDER)) {
    try {
      const converted = convert(source, warn);
      if (!converted) throw new SourceError('The file names no chassis');
      const unit = finish(converted);
      const file = unitFile(unit);
      if (ids.has(unit.id) || units.has(file))
        throw new SourceError(
          `Duplicate unit id or output path: ${unit.id}, ${file}`,
        );
      ids.add(unit.id);
      units.set(file, unit);
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      errors.push(`Failed to convert ${source.file}: ${error.message}`);
    }
  }

  // An existing file keeps the newline at its end; the committed files have one.
  const text = (file: string, value: JsonValue) =>
    writeJson(value, { indent: 2 }) +
    (endsWithNewline(path.join(output, file)) ? '\n' : '');
  const index = buildIndex([...units], generatedAt, false);
  return {
    files: new Map([
      ...[...units].map(([file, unit]) => [file, text(file, unit)] as const),
      ['index.json', text('index.json', index)],
    ]),
    // The Python converter of this family writes no parity report and no run log.
    reports: new Map(),
    summary: {
      converter: 'mtf_converter',
      source: path.join(mekfiles, FOLDER),
      output,
      converted: units.size,
      errors: errors.length,
    },
    errors,
  };
}

export const battlemechFamily: Family = {
  name: 'battlemechs',
  strictName: 'battlemechs',
  strictText: false,
  // The Python export loses the reason of a rejected file, so its row has none either.
  convertSource: (source, warn) => {
    try {
      return convert(source, warn);
    } catch (error) {
      if (!(error instanceof SourceError)) throw error;
      warn(`Error parsing ${source.file}: ${error.message}`);
      return undefined;
    }
  },
  buildCatalog,
};
