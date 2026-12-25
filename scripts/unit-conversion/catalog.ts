/** Builds the committed form of a family: unit files, manifest and index, plus the run reports. */
import path from 'node:path';

import type { JsonObject, JsonValue } from './json';
import type { BlkFile, SourceFile } from './source';

import { compareText, jsonNumber, writeJson } from './json';
import { SourceError, strip } from './python-values';
import { readBlkFile, readSources } from './source';
import indexRules from './unit-index-rules.json';

export type Warn = (message: string) => void;

export interface Unit extends JsonObject {
  readonly id: string;
  readonly chassis: string;
  readonly model: string;
  readonly unitType: string;
}

/** File texts by path relative to the folder they belong in. */
export type Files = ReadonlyMap<string, string>;

export interface CatalogOptions {
  /** The mekfiles folder of mm-data. */
  readonly mekfiles: string;
  /** The family folder, as the run log names it. */
  readonly output: string;
  /** A family folder whose designs keep their ids; only BattleMechs have this. */
  readonly preserveIdsFrom?: string;
  /** The index time; the only value that does not come from the source. */
  readonly generatedAt: string;
  readonly warn: Warn;
}

export interface Catalog {
  /** Unit files, `units-manifest.json` and `index.json`, relative to the family folder. */
  readonly files: Files;
  /** Parity report and run log, relative to the reports folder. */
  readonly reports: Files;
  readonly summary: JsonObject;
  /** One line per rejected source or failed check; nothing may be written when there is one. */
  readonly errors: readonly string[];
}

/** What the commands need from a unit family. */
export interface Family {
  /** The folder name below `public/data/units`. */
  readonly name: string;
  /** The name in `strict-families.json`. */
  readonly strictName: string;
  /** The BV tools read these families from their source text and not from the converted unit. */
  readonly strictText: boolean;
  /** Converts one source of the strict folders; undefined when the family has no unit for it. */
  readonly convertSource: (source: SourceFile, warn: Warn) => Unit | undefined;
  readonly buildCatalog: (options: CatalogOptions) => Catalog;
}

/** A design whose converted value must lie in a range, as a check on the whole run. */
export interface ParityTarget {
  readonly chassis: string;
  readonly min: number;
  readonly max: number;
  /** The manifest field, when the targets of a family do not share one. */
  readonly field?: string;
}

export interface BlkFamily {
  readonly name: string;
  readonly strictName: string;
  readonly strictText?: boolean;
  /** The name in the run log and the report files, for example `protomech`. */
  readonly reportName: string;
  /** The mekfiles folders of the catalog. */
  readonly folders: readonly string[];
  /** Reject a file with invalid UTF-8 instead of replacing the bytes. */
  readonly strictUtf8?: boolean;
  readonly convert: (file: BlkFile, warn: Warn) => Unit | undefined;
  /** Converts a strict source that `convert` has no unit for. */
  readonly convertOther?: BlkFamily['convert'];
  readonly manifestEntry: (unit: Unit) => JsonObject;
  /** Unit types that the run log counts apart from other skipped files. */
  readonly unsupportedUnitTypes?: ReadonlySet<string>;
  /** The unit file name without `.json`; by default `/` and `:` become `-`. */
  readonly fileName?: (designName: string, unit: Unit) => string;
  readonly parity: {
    readonly targets: readonly ParityTarget[];
    /** The manifest field that every target checks. */
    readonly field?: string;
    /** The end of the report keys, for example `_tons`. */
    readonly suffix: string;
    /** Check the last design of a chassis instead of the first. */
    readonly lastDesign?: boolean;
  };
}

/** The named fields of a unit in the given order; a field it does not have is null. */
export function pick(unit: JsonObject, fields: readonly string[]): JsonObject {
  return Object.fromEntries(
    fields.map((field) => [field, unit[field] ?? null]),
  );
}

function pretty(value: JsonValue): string {
  return writeJson(value, { indent: 2 });
}

const INDEX_VERSION = '1.0.0';

// The list filters read these from the index. The weight class of a support
// vehicle depends on its movement (EntityWeightClass.java:80-97), a fixed-wing
// support unit has its own classes (:302-309), and battle armor tonnage is not
// its suit class (:48-52).
const EXTRA_INDEX_FIELD: ReadonlyMap<string, string> = new Map([
  ['Aerospace', 'subType'],
  ['Conventional Fighter', 'subType'],
  ['Small Craft', 'subType'],
  ['Support Vehicle', 'motionType'],
  ['BattleArmor', 'weightClass'],
  ['Battle Armor', 'weightClass'],
]);

function indexEntry(
  unit: Unit,
  file: string,
  hasUnitType: boolean,
): JsonObject {
  const extra = EXTRA_INDEX_FIELD.get(unit.unitType);
  // The index needs a number; zero marks a platoon without a converted weight.
  const tonnage =
    unit.unitType === 'Infantry' ? (unit.tonnage ?? 0) : unit.tonnage;
  const entry: Record<string, JsonValue | undefined> = {
    id: unit.id,
    chassis: unit.chassis,
    model: unit.model,
    ...(unit.clanName ? { clanName: unit.clanName } : {}),
    ...(hasUnitType ? { unitType: unit.unitType } : {}),
    ...(extra === undefined ? {} : { [extra]: unit[extra] }),
    tonnage,
    techBase: unit.techBase,
    year: unit.year,
    role: unit.role ?? '',
    rulesLevel: unit.rulesLevel,
    path: file,
  };
  const missing = Object.keys(entry).filter((key) => entry[key] === undefined);
  if (missing.length > 0)
    throw new SourceError(`${file} has no ${missing.join(', ')} for the index`);
  return entry;
}

function byName(left: Unit, right: Unit): number {
  return (
    compareText(left.chassis, right.chassis) ||
    compareText(left.model, right.model)
  );
}

/** The ids that occur more than once. An id has to be unique in its family only. */
export function duplicateIds(units: readonly Unit[]): string[] {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const { id } of units) (seen.has(id) ? twice : seen).add(id);
  return [...twice];
}

/**
 * The `index.json` of a family from its units and their file names. The
 * BattleMech index is older than the others and has no `unitType`.
 */
export function buildIndex(
  units: readonly (readonly [file: string, unit: Unit])[],
  generatedAt: string,
  hasUnitType = true,
): JsonObject {
  const entries = [...units]
    .sort(
      ([, left], [, right]) =>
        byName(left, right) || compareText(left.id, right.id),
    )
    .map(([file, unit]) => indexEntry(unit, file, hasUnitType));
  return {
    version: INDEX_VERSION,
    generatedAt,
    totalUnits: entries.length,
    units: entries,
  };
}

function checkParity(
  parity: BlkFamily['parity'],
  manifest: readonly JsonObject[],
  warn: Warn,
) {
  const byChassis = new Map<string, JsonObject>();
  for (const entry of manifest) {
    const key = String(entry.chassis).toLowerCase();
    if (parity.lastDesign || !byChassis.has(key)) byChassis.set(key, entry);
  }
  let failures = 0;
  const records = parity.targets.map((target): JsonObject => {
    const { chassis, min, max } = target;
    const field = target.field ?? parity.field ?? '';
    const expected = {
      chassis,
      [`expected_min${parity.suffix}`]: min,
      [`expected_max${parity.suffix}`]: max,
      field: target.field,
    };
    const entry = byChassis.get(chassis.toLowerCase());
    if (entry === undefined) {
      failures += 1;
      warn(`Parity: '${chassis}' not found in output`);
      return { ...expected, status: 'missing' };
    }
    const actual = entry[field] ?? 0;
    const number = jsonNumber(actual) ?? Number.NaN;
    const ok = number >= min && number <= max;
    if (!ok) {
      failures += 1;
      warn(`Parity FAIL: ${chassis} ${field}=${number} [${min},${max}]`);
    }
    return {
      ...expected,
      [`actual${parity.suffix}`]: actual,
      // Always 0: no manifest has an equipment list. Kept as Python writes it.
      actual_equipment_count: 0,
      status: ok ? 'ok' : 'fail',
    };
  });
  return { failures, records };
}

function buildBlkCatalog(family: BlkFamily, options: CatalogOptions): Catalog {
  const { warn } = options;
  const errors: string[] = [];
  const units: Unit[] = [];
  const skipped = { unsupported: 0, other: 0 };
  for (const folder of family.folders) {
    for (const source of readSources(options.mekfiles, folder)) {
      try {
        const file = readBlkFile(source, family.strictUtf8);
        const unit = family.convert(file, warn);
        if (unit) units.push(unit);
        else if (
          family.unsupportedUnitTypes?.has(String(file.tags.get('UnitType')))
        )
          skipped.unsupported += 1;
        else skipped.other += 1;
      } catch (error) {
        if (!(error instanceof SourceError)) throw error;
        errors.push(`Failed to convert ${source.file}: ${error.message}`);
      }
    }
  }

  const files = new Map<string, string>();
  const named: [string, Unit][] = [];
  const fileName =
    family.fileName ?? ((name: string) => name.replace(/[/:]/g, '-'));
  for (const unit of units) {
    const file = `${fileName(strip(`${unit.chassis} ${unit.model}`), unit)}.json`;
    if (files.has(file)) errors.push(`Two designs share the file ${file}`);
    files.set(file, pretty(unit));
    named.push([file, unit]);
  }
  for (const id of duplicateIds(units))
    errors.push(`Two designs share the id ${family.name}/${id}`);

  const manifest = [...units].sort(byName).map(family.manifestEntry);
  files.set(
    'units-manifest.json',
    pretty({ type: family.name, count: units.length, units: manifest }),
  );
  files.set('index.json', pretty(buildIndex(named, options.generatedAt)));

  // The report looks at the designs in source order.
  const { failures, records } = checkParity(
    family.parity,
    units.map(family.manifestEntry),
    warn,
  );
  if (errors.length === 0 && failures > 0)
    errors.push(`${failures} parity check(s) failed`);
  // One folder: the converter was pointed at it. More: at the mekfiles folder.
  const [folder = '', ...others] = family.folders;
  const summary = {
    converter: `blk_${family.reportName}_converter`,
    source: path.join(options.mekfiles, others.length > 0 ? '' : folder),
    output: options.output,
    converted: units.length,
    ...(family.unsupportedUnitTypes?.size
      ? {
          skipped_unsupported: skipped.unsupported,
          skipped_other: skipped.other,
        }
      : { skipped: skipped.other }),
    errors: 0,
    parity_failures: failures,
  };
  const reports = new Map([
    [
      `blk-${family.reportName}-parity.json`,
      pretty({
        type: family.name,
        fixture_count: records.length,
        failures,
        records,
      }),
    ],
    [
      `blk-${family.reportName}-run-log.json`,
      writeJson(summary, { indent: 2, ascii: true }),
    ],
  ]);
  return { files, reports, summary, errors };
}

/** Makes a family out of what is special about its BLK files. */
export function blkFamily(family: BlkFamily): Family {
  return {
    name: family.name,
    strictName: family.strictName,
    strictText: family.strictText ?? false,
    convertSource: (source, warn) => {
      const file = readBlkFile(source, family.strictUtf8);
      return family.convert(file, warn) ?? family.convertOther?.(file, warn);
    },
    buildCatalog: (options) => buildBlkCatalog(family, options),
  };
}

/** Hand-made units in the committed folders that have no source file and are not in the index. */
export function fixtureFiles(family: string): readonly string[] {
  const fixtures: Readonly<Record<string, readonly string[] | undefined>> =
    indexRules.fixtures;
  return fixtures[family] ?? [];
}

/** The files of a unit folder that are not units. */
export const NON_UNIT_FILES: ReadonlySet<string> = new Set(indexRules.nonUnits);
