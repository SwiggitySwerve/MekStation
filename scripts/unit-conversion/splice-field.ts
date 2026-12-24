/**
 * Writes one text field of the converted BattleMechs into the committed catalog
 * and leaves every other byte as it is (AGENTS.md, invariant 4).
 *
 *   node --import tsx scripts/unit-conversion/splice-field.ts --source <mekfiles> [--check]
 *
 * --source  the data/mekfiles folder of the pinned mm-data checkout
 * --field   the field, in the unit file and in its index row; default rulesLevel
 * --check   write nothing; exit 1 when a file would change
 */
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { isDeepStrictEqual, parseArgs } from 'node:util';

import { battlemechFamily } from './families/battlemech';

type Fields = Readonly<Record<string, unknown>>;
type Index = { readonly units: readonly (Fields & { path: string })[] };

const CATALOG = path.resolve(__dirname, '../../public/data/units/battlemechs');

/**
 * Sets the only top-level `field` of a two-space indented JSON object. Fails
 * unless the result differs from the old object in that field alone.
 */
export function spliceField(
  text: string,
  indent: string,
  field: string,
  value: string,
): string {
  const start = `\n${indent}"${field}": `;
  const parts = text.split(start);
  if (parts.length !== 2) throw new Error(`Not exactly one ${field}`);
  const [before = '', after = ''] = parts;
  const result =
    before + start + after.replace(/^"[^"\\\n]*"/, () => JSON.stringify(value));
  const old: Fields = JSON.parse(text);
  if (!isDeepStrictEqual(JSON.parse(result), { ...old, [field]: value }))
    throw new Error(`More than ${field} would change`);
  return result;
}

/** The new texts of the files that change, and how many units go from one value to another. */
export function spliceCatalog(
  folder: string,
  converted: ReadonlyMap<string, string>,
  field: string,
) {
  const files = new Map<string, string>();
  const counts = new Map<string, number>();
  const indexText = readFileSync(path.join(folder, 'index.json'), 'utf8');
  const index: Index = JSON.parse(indexText);
  const fresh = new Map(
    (JSON.parse(converted.get('index.json') ?? '') as Index).units.map(
      (row) => [row.path, row],
    ),
  );
  if (fresh.size !== index.units.length)
    throw new Error(`${index.units.length} units, ${fresh.size} converted`);

  // Each row of the index is one object at an indent of four spaces.
  const rows = indexText.split(/(?<=\n)(?= {4}\{\n)/);
  if (rows.length !== index.units.length + 1)
    throw new Error('The index has an unexpected layout');
  index.units.forEach((row, at) => {
    const value = fresh.get(row.path)?.[field];
    if (fresh.get(row.path)?.id !== row.id || typeof value !== 'string')
      throw new Error(`${row.path} has no converted unit with its id`);
    const text = readFileSync(path.join(folder, row.path), 'utf8');
    const old = (JSON.parse(text) as Fields)[field];
    if (old !== row[field])
      throw new Error(`${row.path} and its index row disagree`);
    if (old === value) return;
    files.set(row.path, spliceField(text, '  ', field, value));
    const [object = '', end = ''] = rows[at + 1]?.split(/(?<=\n {4}\})/) ?? [];
    rows[at + 1] = spliceField(object, '      ', field, value) + end;
    const change = `${String(old)} -> ${value}`;
    counts.set(change, (counts.get(change) ?? 0) + 1);
  });
  if (files.size > 0) files.set('index.json', rows.join(''));
  return { files, counts };
}

if (require.main === module) {
  const { values } = parseArgs({
    options: {
      source: { type: 'string' },
      field: { type: 'string', default: 'rulesLevel' },
      check: { type: 'boolean', default: false },
    },
  });
  if (!values.source) throw new Error('--source is required');
  const catalog = battlemechFamily.buildCatalog({
    mekfiles: path.normalize(values.source),
    output: CATALOG,
    generatedAt: '',
    warn: () => undefined,
  });
  if (catalog.errors.length > 0) throw new Error(catalog.errors.join('\n'));
  const { files, counts } = spliceCatalog(CATALOG, catalog.files, values.field);
  if (!values.check)
    for (const [file, text] of files)
      writeFileSync(path.join(CATALOG, file), text);
  console.log(
    JSON.stringify({
      family: 'battlemechs',
      field: values.field,
      units: Math.max(0, files.size - 1),
      changes: Object.fromEntries(counts),
    }),
  );
  if (values.check && files.size > 0) process.exitCode = 1;
}
