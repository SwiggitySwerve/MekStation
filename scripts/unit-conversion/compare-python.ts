/**
 * Compares one family in TypeScript with the recorded Python output, byte by byte.
 *
 *   npm run units:compare -- --family protomechs [--recording <dir>] [--source <mekfiles>]
 *
 * Temporary: this file, `record-python.sh` and the recording go when the Python
 * converters go. Exits 1 on any difference and when nothing was compared.
 */
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

import type { Family } from './catalog';
import type { JsonValue } from './json';

import { findFamilies } from './families';
import { isJsonArray, jsonEntries, parseJson, writeJson } from './json';
import { listFiles } from './source';
import { STRICT_FOLDERS, exportStrict } from './strict-export';

const CACHE = path.join(homedir(), '.cache/mekstation-toolchain');

const REPO = path.resolve(__dirname, '../..');

/** The committed units, whose ids the `catalog-keep-ids` recording kept. */
const UNITS = path.join(REPO, 'public/data/units');

/** The index time of the recording (`record-python.sh`). */
const RECORDED_AT = '2026-12-22T00:00:00';

/** How much of a value a message shows. */
const SHOWN = 160;

/** The first character that differs and what follows it. */
function byteDifference(expected: string, actual: string): string {
  let index = 0;
  while (index < expected.length && expected[index] === actual[index])
    index += 1;
  const near = (text: string) => JSON.stringify(text.slice(index, index + 40));
  return `character ${index}: Python ${near(expected)}, TypeScript ${near(actual)}`;
}

/** The place and both values of the first difference between two JSON values. */
export function firstDifference(
  expected: JsonValue | undefined,
  actual: JsonValue | undefined,
  at = '',
): string | undefined {
  const text = (value: JsonValue | undefined) =>
    value === undefined ? 'nothing' : writeJson(value).slice(0, SHOWN);
  const report = `${at || '<root>'}: Python ${text(expected)}, TypeScript ${text(actual)}`;
  if (expected === undefined || actual === undefined)
    return expected === actual ? undefined : report;

  if (isJsonArray(expected) && isJsonArray(actual)) {
    const length = Math.max(expected.length, actual.length);
    for (let index = 0; index < length; index += 1) {
      const place = `${at}[${index}]`;
      const found = firstDifference(expected[index], actual[index], place);
      if (found) return found;
    }
    return undefined;
  }

  const left = isJsonArray(expected) ? undefined : jsonEntries(expected);
  const right = isJsonArray(actual) ? undefined : jsonEntries(actual);
  if (!left || !right) {
    const [python, typescript] = [writeJson(expected), writeJson(actual)];
    if (python === typescript) return undefined;
    // Two long texts can have the same beginning, so show where they part.
    return python.length > SHOWN && typescript.length > SHOWN
      ? `${at}: ${byteDifference(python, typescript)}`
      : report;
  }
  for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
    const [leftKey, leftValue] = left[index] ?? [];
    const [rightKey, rightValue] = right[index] ?? [];
    const place = `${at}${at && '.'}${leftKey ?? rightKey}`;
    if (leftKey !== rightKey)
      return `${place}: Python has the key ${leftKey ?? 'nothing'} here, TypeScript ${rightKey ?? 'nothing'}`;
    const found = firstDifference(leftValue, rightValue, place);
    if (found) return found;
  }
  return undefined;
}

function describeJson(expected: string, actual: string): string {
  try {
    const found = firstDifference(parseJson(expected), parseJson(actual));
    return found ?? byteDifference(expected, actual);
  } catch {
    return byteDifference(expected, actual);
  }
}

/** Where two texts differ; an NDJSON text is compared row by row. Undefined for equal texts. */
export function describeDifference(
  name: string,
  expected: string,
  actual: string,
): string | undefined {
  if (expected === actual) return undefined;
  if (!name.endsWith('.ndjson')) return describeJson(expected, actual);
  const rows = expected.split('\n');
  const others = actual.split('\n');
  const differing = rows.flatMap((row, index) =>
    row === others[index] ? [] : [index],
  );
  const first = differing[0] ?? rows.length;
  const count = Math.max(differing.length, others.length - rows.length);
  const detail = describeJson(rows[first] ?? '', others[first] ?? '');
  return `${count} row(s) differ; row ${first + 1}: ${detail}`;
}

/**
 * The receipts with the `converterInputs` of the recording. That field hashes the
 * converter files themselves, which are other files than those of Python; every
 * other byte of a receipt is compared.
 */
function withRecordedInputs(
  recording: string,
  folder: string,
  files: ReadonlyMap<string, string>,
): ReadonlyMap<string, string> {
  const inputs = /"converterInputs":\s*\{[^{}]*\}/;
  return new Map(
    [...files].map(([name, text]) => {
      const file = path.join(recording, folder, name);
      const recorded = existsSync(file) && name.endsWith('.manifest.json');
      const [own] = recorded
        ? (inputs.exec(readFileSync(file, 'utf8')) ?? [])
        : [];
      return [name, own ? text.replace(inputs, () => own) : text] as const;
    }),
  );
}

export interface Comparison {
  readonly compared: number;
  readonly problems: readonly string[];
}

/** Compares produced files with the recorded ones; `scopes` are the folders or files that belong to them. */
export function compareWithRecording(
  recording: string,
  scopes: readonly string[],
  produced: ReadonlyMap<string, string>,
): Comparison {
  const recorded = scopes.flatMap((scope) => {
    if (path.extname(scope)) return [scope];
    const folder = path.join(recording, scope);
    if (!existsSync(folder)) return [];
    return listFiles(folder, ['.json', '.ndjson']).map(
      (name) => `${scope}/${name}`,
    );
  });
  const problems: string[] = [];
  let compared = 0;
  for (const name of new Set([...recorded, ...produced.keys()])) {
    const file = path.join(recording, name);
    const actual = produced.get(name);
    if (!existsSync(file)) problems.push(`${name}: not in the recording`);
    else if (actual === undefined)
      problems.push(`${name}: missing in TypeScript`);
    else {
      compared += 1;
      const expected = readFileSync(file);
      if (expected.equals(Buffer.from(actual))) continue;
      const text = expected.toString('utf8');
      problems.push(
        `${name}: ${describeDifference(name, text, actual) ?? 'the bytes differ'}`,
      );
    }
  }
  return { compared, problems };
}

/** The recorded reports of a family; BattleMechs have none. */
export function recordedReports(
  recording: string,
  familyName: string,
): string[] {
  const prefix = `blk-${familyName.replace(/s$/, '')}-`;
  return listFiles(path.join(recording, 'validation-output'), ['.json'])
    .filter((name) => name.startsWith(prefix))
    .map((name) => `validation-output/${name}`);
}

interface Paths {
  readonly recording: string;
  readonly mekfiles: string;
}

/** Runs every form of a family and compares each with its recording. */
export function compareFamily(family: Family, paths: Paths): Comparison {
  const warn = () => undefined;
  const produced = new Map<string, string>();
  const add = (folder: string, files: ReadonlyMap<string, string>) => {
    for (const [name, text] of files) produced.set(`${folder}/${name}`, text);
  };

  const catalog = family.buildCatalog({
    mekfiles: paths.mekfiles,
    output: `catalog/${family.name}`,
    generatedAt: RECORDED_AT,
    warn,
  });
  add(`catalog/${family.name}`, catalog.files);
  add('validation-output', catalog.reports);
  const keepIds = `catalog-keep-ids/${family.name}`;
  const errors = [...catalog.errors];
  if (existsSync(path.join(paths.recording, keepIds))) {
    const kept = family.buildCatalog({
      mekfiles: paths.mekfiles,
      output: keepIds,
      generatedAt: RECORDED_AT,
      preserveIdsFrom: path.join(UNITS, family.name),
      warn,
    });
    add(keepIds, kept.files);
    errors.push(...kept.errors);
  }
  for (const [folder, objects] of [
    ['strict', false],
    ['objects', true],
  ] as const) {
    const scope = `${folder}/${family.strictName}`;
    const files = exportStrict([family], {
      mekfiles: paths.mekfiles,
      root: REPO,
      objects,
      warn,
    });
    add(scope, withRecordedInputs(paths.recording, scope, files));
  }

  const scopes = [
    `catalog/${family.name}`,
    keepIds,
    `strict/${family.strictName}`,
    `objects/${family.strictName}`,
    ...recordedReports(paths.recording, family.name),
  ];
  const { compared, problems } = compareWithRecording(
    paths.recording,
    scopes,
    produced,
  );
  return { compared, problems: [...errors, ...problems] };
}

/** Compares the export of all families together; possible once every family is ported. */
function compareFullExport(
  families: readonly Family[],
  paths: Paths,
): Comparison {
  const files = exportStrict(families, {
    mekfiles: paths.mekfiles,
    root: REPO,
    objects: false,
    warn: () => undefined,
  });
  const produced = [
    ...withRecordedInputs(paths.recording, 'strict/full', files),
  ].map(([name, text]) => [`strict/full/${name}`, text] as const);
  return compareWithRecording(
    paths.recording,
    ['strict/full'],
    new Map(produced),
  );
}

function main(): number {
  const { values } = parseArgs({
    options: {
      family: { type: 'string', default: 'all' },
      recording: {
        type: 'string',
        default: path.join(CACHE, 'unit-port/python/run1'),
      },
      source: {
        type: 'string',
        default: path.join(CACHE, 'mm-data/data/mekfiles'),
      },
      limit: { type: 'string', default: '20' },
    },
  });
  const paths = {
    recording: values.recording,
    mekfiles: values.source,
  };
  let failed = false;
  const report = (name: string, { compared, problems }: Comparison) => {
    for (const problem of problems.slice(0, Number(values.limit)))
      console.log(`  ${problem}`);
    console.log(
      `${name}: ${compared} files compared, ${problems.length} differences`,
    );
    if (compared === 0 || problems.length > 0) failed = true;
  };
  const families = findFamilies(values.family);
  for (const family of families)
    report(family.name, compareFamily(family, paths));
  if (families.length === STRICT_FOLDERS.size)
    report('full strict export', compareFullExport(families, paths));
  return failed ? 1 : 0;
}

if (require.main === module) process.exitCode = main();
