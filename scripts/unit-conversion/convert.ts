/**
 * Converts the pinned MegaMek unit files.
 *
 *   npm run units:convert -- --family protomechs --source <mekfiles> --out <dir>
 *
 * --family        a folder name of public/data/units, or `all`
 * --source        the data/mekfiles folder of the pinned mm-data checkout
 * --out           catalog: the folder that holds the family folders
 *                 strict and objects: the folder for the NDJSON file
 * --form          catalog (default), strict or objects; strict and objects
 *                 hold only the families of strict-families.json
 * --check         write nothing; exit 1 when the files in --out differ
 * --generated-at  the time in index.json, an ISO 8601 date or date-time;
 *                 default now, with --check the committed one
 * --reports       the folder for the parity report and run log
 * --preserve-ids-from  a folder like --out; BattleMechs that it holds keep their
 *                 ids and files; default the catalog in --out, if there is one
 */
import {
  existsSync,
  mkdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { z } from 'zod';

import type { Family, Files } from './catalog';

import { fixtureFiles } from './catalog';
import { findFamilies } from './families';
import { writeJson } from './json';
import { listFiles } from './source';
import { exportStrict } from './strict-export';

const REPO = path.resolve(__dirname, '../..');

/** The index takes the text as written, so only a real date may reach it. */
const GeneratedAt = z.union([
  z.iso.date(),
  z.iso.datetime({ local: true, offset: true }),
]);

function warn(message: string): void {
  console.error(`WARNING ${message}`);
}

export function writeFiles(folder: string, files: Files): void {
  for (const [name, text] of files) {
    const file = path.join(folder, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
}

/** One line for each file that is missing, different or not expected in a folder. */
export function findStale(
  folder: string,
  files: Files,
  allowed: readonly string[] = [],
): string[] {
  const present = existsSync(folder) ? listFiles(folder, ['.json']) : [];
  const stale = [...files].flatMap(([name, text]) => {
    const file = path.join(folder, name);
    if (!existsSync(file)) return [`missing: ${file}`];
    return readFileSync(file, 'utf8') === text ? [] : [`different: ${file}`];
  });
  const extra = present.filter(
    (name) => !files.has(name) && !allowed.includes(name),
  );
  return [
    ...stale,
    ...extra.map((name) => `not converted: ${path.join(folder, name)}`),
  ];
}

/** The time in an existing index, so that a check does not fail on the clock. */
function committedTime(folder: string): string | undefined {
  const file = path.join(folder, 'index.json');
  if (!existsSync(file)) return undefined;
  const index: { readonly generatedAt?: string } = JSON.parse(
    readFileSync(file, 'utf8'),
  );
  return index.generatedAt;
}

interface CatalogRun {
  readonly mekfiles: string;
  readonly out: string;
  readonly reports: string;
  readonly generatedAt: string | undefined;
  readonly preserveIdsFrom: string | undefined;
  readonly check: boolean;
}

/** Converts every family first, so that one rejected source leaves all files as they were. */
function runCatalog(families: readonly Family[], run: CatalogRun): string[] {
  const results = families.map((family) => {
    const output = path.join(run.out, family.name);
    const generatedAt =
      run.generatedAt ??
      (run.check ? committedTime(output) : undefined) ??
      new Date().toISOString();
    const { mekfiles } = run;
    const catalog = family.buildCatalog({
      mekfiles,
      output,
      generatedAt,
      preserveIdsFrom:
        run.preserveIdsFrom && path.join(run.preserveIdsFrom, family.name),
      warn,
    });
    return { family, output, catalog };
  });
  const errors = results.flatMap(({ catalog }) => catalog.errors);
  if (errors.length > 0) return errors;

  for (const { catalog } of results) console.log(writeJson(catalog.summary));
  if (run.check)
    return results.flatMap(({ family, output, catalog }) =>
      findStale(output, catalog.files, fixtureFiles(family.name)),
    );
  for (const { output, catalog } of results) {
    writeFiles(output, catalog.files);
    writeFiles(run.reports, catalog.reports);
  }
  return [];
}

/** Whether a folder is, or would be created, inside another one; links are followed. */
export function isInside(folder: string, parent: string): boolean {
  let present = path.resolve(folder);
  while (!existsSync(present)) present = path.dirname(present);
  const relative = path.relative(realpathSync(parent), realpathSync(present));
  // Only a first part of exactly `..` leaves the parent: `..name` is a child.
  return relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
}

function required(value: string | undefined, option: string): string {
  if (!value) throw new Error(`--${option} is required`);
  return value;
}

/** Runs the command and returns its exit code. */
export function main(args: readonly string[]): number {
  const { values } = parseArgs({
    args: [...args],
    options: {
      family: { type: 'string' },
      source: { type: 'string' },
      out: { type: 'string' },
      form: { type: 'string', default: 'catalog' },
      check: { type: 'boolean', default: false },
      'generated-at': { type: 'string' },
      'preserve-ids-from': { type: 'string' },
      reports: {
        type: 'string',
        default: path.join(REPO, 'validation-output'),
      },
    },
  });
  const families = findFamilies(required(values.family, 'family'));
  const mekfiles = path.normalize(required(values.source, 'source'));
  const out = required(values.out, 'out');
  const generatedAt = values['generated-at'];
  if (generatedAt !== undefined && !GeneratedAt.safeParse(generatedAt).success)
    throw new Error(
      `--generated-at must be an ISO 8601 date or date-time, not "${generatedAt}"`,
    );
  const errors: string[] = [];

  if (values.form === 'catalog') {
    errors.push(
      ...runCatalog(families, {
        mekfiles,
        out,
        reports: values.reports,
        generatedAt,
        preserveIdsFrom: values['preserve-ids-from'],
        check: values.check,
      }),
    );
  } else if (values.form === 'strict' || values.form === 'objects') {
    if (isInside(out, path.join(REPO, 'public/data')))
      throw new Error('Write this form to a scratch folder, not public/data');
    const files = exportStrict(families, {
      mekfiles,
      root: REPO,
      objects: values.form === 'objects',
      warn,
    });
    if (values.check) errors.push(...findStale(out, files));
    else writeFiles(out, files);
  } else {
    throw new Error(`Unknown form ${values.form}`);
  }

  for (const error of errors) console.error(`ERROR ${error}`);
  return errors.length > 0 ? 1 : 0;
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
