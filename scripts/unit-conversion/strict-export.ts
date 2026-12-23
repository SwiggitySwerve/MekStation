/**
 * Writes one NDJSON row per source file, for the BV tools, with a receipt that
 * names every file the result depends on.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

import type { Family, Files, Warn } from './catalog';
import type { JsonObject } from './json';
import type { SourceFile } from './source';

import folderTable from '../megameklab-conversion/strict-families.json';
import { writeJson } from './json';
import { SourceError } from './python-values';
import {
  comparePaths,
  decodeUtf8,
  listFiles,
  readSources,
  sourceHash,
} from './source';

/** The mekfiles folders of each strict family, in the order of the full export. */
export const STRICT_FOLDERS: ReadonlyMap<string, readonly string[]> = new Map(
  Object.entries(folderTable),
);

export interface StrictOptions {
  readonly mekfiles: string;
  /** The checkout whose files the receipt hashes. */
  readonly root: string;
  /** Write converted units for every family; the result is no BV input. */
  readonly objects: boolean;
  readonly warn: Warn;
}

/**
 * The hash of every converter file and table, by path. `strict-provenance-inputs.json`
 * names this folder and each file outside it that a converter imports directly.
 */
export function converterInputs(root: string): ReadonlyMap<string, string> {
  const spec: {
    readonly directory: string;
    readonly extensions: readonly string[];
    readonly files: readonly string[];
  } = JSON.parse(
    readFileSync(
      path.join(root, 'scripts/unit-conversion/strict-provenance-inputs.json'),
      'utf8',
    ),
  );
  const own = listFiles(
    path.join(root, spec.directory),
    spec.extensions,
  ).filter((name) => !name.startsWith('__tests__/'));
  const names = new Set([
    ...own.map((name) => `${spec.directory}/${name}`),
    ...spec.files,
  ]);
  return new Map(
    [...names]
      .sort(comparePaths)
      .map((name) => [name, sourceHash(readFileSync(path.join(root, name)))]),
  );
}

/** The receipt of `sources.ndjson`: its scope, its hash and the converter inputs. */
export function sourceReceipt(
  payload: Buffer | string,
  scope: string,
  root: string,
): string {
  const folders = strictFolders(scope);
  return receiptText({ scope, folders }, payload, root);
}

/** The mekfiles folders of one strict family, or of `full`. */
export function strictFolders(scope: string): readonly string[] {
  if (scope === 'full') return [...STRICT_FOLDERS.values()].flat();
  const folders = STRICT_FOLDERS.get(scope);
  if (!folders) throw new Error(`Unknown strict family ${scope}`);
  return folders;
}

function receiptText(
  head: JsonObject,
  payload: Buffer | string,
  root: string,
): string {
  const rows = Buffer.from(payload);
  const receipt: JsonObject = {
    version: 1,
    ...head,
    sourceCount: rows.toString('utf8').split('\n').filter(Boolean).length,
    sourcesSha256: createHash('sha256').update(rows).digest('hex'),
    converterInputs: converterInputs(root),
  };
  return `${writeJson(receipt, { indent: 2 })}\n`;
}

function strictRow(
  family: Family,
  source: SourceFile,
  { objects, warn }: StrictOptions,
): JsonObject {
  const row = { path: source.path, sha256: sourceHash(source.bytes) };
  try {
    if (family.strictText && !objects) {
      const sourceText = decodeUtf8(source.bytes, true);
      return { ...row, unit: null, sourceText };
    }
    const unit = family.convertSource(source, warn);
    return unit
      ? { ...row, unit }
      : { ...row, unit: null, reason: 'Converter produced no unit' };
  } catch (error) {
    if (!(error instanceof SourceError)) throw error;
    return { ...row, unit: null, reason: error.message };
  }
}

/** Exports one family, or every family when there is more than one. */
export function exportStrict(
  families: readonly Family[],
  options: StrictOptions,
): Files {
  const [only] = families;
  const scope = families.length === 1 && only ? only.strictName : undefined;
  const lines: string[] = [];
  for (const [name, familyFolders] of STRICT_FOLDERS) {
    const family = families.find((item) => item.strictName === name);
    if (!family) {
      if (scope === undefined) throw new Error(`The family ${name} is missing`);
      continue;
    }
    for (const folder of familyFolders)
      for (const source of readSources(options.mekfiles, folder))
        lines.push(
          `${writeJson(strictRow(family, source, options), { sortKeys: true })}\n`,
        );
  }
  const rows = lines.join('');
  const file = options.objects ? 'catalog-objects.ndjson' : 'sources.ndjson';
  const receipt = options.objects
    ? receiptText(
        { kind: 'catalog-objects-only', family: scope ?? null },
        rows,
        options.root,
      )
    : sourceReceipt(rows, scope ?? 'full', options.root);
  return new Map([
    [file, rows],
    [`${file}.manifest.json`, receipt],
  ]);
}
