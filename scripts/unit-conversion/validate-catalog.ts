/**
 * Checks the committed equipment and unit files against their JSON Schemas, and
 * each unit's BV calculation against its `calculationScope`.
 *
 *   npm run units:validate -- [--shape unit] [--units-dir <dir>] [--report <file>]
 *
 * Exits 1 when a file breaks its schema or when there is no unit to check.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { JsonObject, JsonValue } from './json';
import type { Shape } from './schema';

import { calculationScopeIssues } from '../../packages/engine/src/utils/serialization/calculationScope';
import { NON_UNIT_FILES } from './catalog';
import {
  isJsonArray,
  jsonEntries,
  jsonNumber,
  parseJson,
  writeJson,
} from './json';
import { validate } from './schema';
import { listFiles } from './source';

const REPO = path.resolve(__dirname, '../..');
const EQUIPMENT = 'public/data/equipment/official';
const UNITS = 'public/data/units';
/** The folder of the committed unit files. */
export const UNITS_DIR = path.join(REPO, UNITS);

/** The equipment folder of each shape. `physical.json` lies among the weapons but has its own shape. */
const CORPUS = {
  ammunition: ['ammunition', () => true],
  electronics: ['electronics', () => true],
  misc_equipment: ['miscellaneous', () => true],
  physical_weapon: ['weapons', (name: string) => name === 'physical.json'],
  weapon: ['weapons', (name: string) => name !== 'physical.json'],
} as const;

export const SHAPES = [
  'ammunition',
  'electronics',
  'misc_equipment',
  'physical_weapon',
  'unit',
  'weapon',
] as const satisfies readonly Shape[];

type CheckedShape = (typeof SHAPES)[number];

interface FileResult {
  readonly items: number;
  readonly failures: readonly JsonObject[];
}

function fileFailure(message: string): FileResult {
  return { items: 0, failures: [{ id: '<file>', errors: [message] }] };
}

function read(file: string): JsonValue | undefined {
  try {
    return parseJson(readFileSync(file, 'utf8'));
  } catch (error) {
    if (error instanceof SyntaxError) return undefined;
    throw error;
  }
}

/** The `id` of an object, null for anything else. */
function idOf(value: JsonValue): JsonValue {
  return jsonEntries(value)?.find(([key]) => key === 'id')?.[1] ?? null;
}

/** The rules a unit document must keep that its schema leaves open. */
function unitRuleErrors(unit: JsonValue): string[] {
  const facts = Object.fromEntries(
    (jsonEntries(unit) ?? []).map(([key, value]) => [
      key,
      jsonNumber(value) ?? value,
    ]),
  );
  return calculationScopeIssues(facts).map(
    (issue) => `unit.calculationScope: ${issue}`,
  );
}

function checkItems(shape: Shape, items: readonly JsonValue[]): FileResult {
  const failures = items.flatMap((item, index) => {
    const errors = [
      ...validate(shape, item),
      ...(shape === 'unit' ? unitRuleErrors(item) : []),
    ];
    return errors.length > 0 ? [{ index, id: idOf(item), errors }] : [];
  });
  return { items: items.length, failures };
}

function checkUnitFile(file: string): FileResult {
  const unit = read(file);
  if (unit === undefined) return { ...fileFailure('Not JSON'), items: 1 };
  if (!jsonEntries(unit))
    return { ...fileFailure('Unit file is not a JSON object.'), items: 1 };
  return checkItems('unit', [unit]);
}

function checkEquipmentFile(shape: Shape, file: string): FileResult {
  const document = read(file);
  if (document === undefined) return fileFailure('Not JSON');
  const items = jsonEntries(document)?.find(([key]) => key === 'items')?.[1];
  if (!isJsonArray(items)) return fileFailure("File missing 'items' array.");
  return checkItems(shape, items);
}

/** The unit files under a folder, without the lists that lie among them. */
export function unitFiles(unitsDir: string): readonly string[] {
  const names = existsSync(unitsDir) ? listFiles(unitsDir, ['.json']) : [];
  return names.filter((name) => !NON_UNIT_FILES.has(path.basename(name)));
}

function checkShape(
  shape: CheckedShape,
  unitsDir: string,
): ReadonlyMap<string, FileResult> {
  if (shape === 'unit') {
    // Committed files are named from the repository, scratch files from their folder.
    const prefix = unitsDir === UNITS_DIR ? `${UNITS}/` : '';
    return new Map(
      unitFiles(unitsDir).map((name) => [
        prefix + name,
        checkUnitFile(path.join(unitsDir, name)),
      ]),
    );
  }
  const [folder, includes] = CORPUS[shape];
  const root = path.join(REPO, EQUIPMENT, folder);
  return new Map(
    listFiles(root, ['.json'])
      .filter((name) => !name.includes('/') && includes(name))
      .map((name) => [
        `${EQUIPMENT}/${folder}/${name}`,
        checkEquipmentFile(shape, path.join(root, name)),
      ]),
  );
}

export interface ValidationReport {
  readonly files: number;
  readonly items: number;
  readonly failures: number;
  readonly units: number;
  /** The report file, as the CI artifact holds it. */
  readonly text: string;
}

/** Checks every file of the shapes and lists each violation under its file. */
export function validateCatalog(
  shapes: readonly CheckedShape[] = SHAPES,
  unitsDir: string = UNITS_DIR,
): ValidationReport {
  const totals = { files: 0, items: 0, failures: 0 };
  let units = 0;
  const results: Record<string, ReadonlyMap<string, JsonValue>> = {};
  for (const shape of shapes) {
    const checked = checkShape(shape, path.resolve(unitsDir));
    if (shape === 'unit') units = checked.size;
    for (const result of checked.values()) {
      totals.files += 1;
      totals.items += result.items;
      totals.failures += result.failures.length;
    }
    results[shape] = new Map(
      [...checked].map(([file, result]) => [file, result.failures]),
    );
  }
  const text = writeJson({ shapes, totals, results }, { indent: 2 });
  return { ...totals, units, text };
}

function isCheckedShape(name: string): name is CheckedShape {
  return SHAPES.some((shape) => shape === name);
}

/** Runs the command and returns its exit code. */
export function main(args: readonly string[]): number {
  const { values } = parseArgs({
    args: [...args],
    options: {
      shape: { type: 'string', multiple: true, default: [...SHAPES] },
      'units-dir': { type: 'string', default: UNITS_DIR },
      report: {
        type: 'string',
        default: path.join(REPO, 'validation-output/schema-bridge-report.json'),
      },
    },
  });
  const shapes = values.shape.filter(isCheckedShape);
  if (shapes.length !== values.shape.length)
    throw new Error(`Unknown shape; use ${SHAPES.join(', ')}`);

  const report = validateCatalog(shapes, values['units-dir']);
  mkdirSync(path.dirname(values.report), { recursive: true });
  writeFileSync(values.report, report.text);
  console.log(
    `${report.files} files, ${report.items} items, ${report.failures} failures; report: ${values.report}`,
  );
  if (report.failures > 0) return 1;
  // A mistyped folder must not pass as "nothing wrong".
  if (shapes.includes('unit') && report.units === 0) {
    console.error(`No unit files under ${values['units-dir']}`);
    return 1;
  }
  return 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
