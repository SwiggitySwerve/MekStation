#!/usr/bin/env node
// Compare tool for the load port:
//
//   --java-terms  term-wise against the committed Java reference with C1's mapping
//               (parity-0c/compare/compare-family.cjs): raw keys, no folding, absent counted.
//
// Rules live in
// scripts/runtime-parity/shared/compare.mjs (one owner, shared with the reopen port).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { compareTermsToJava } from '../shared/compare.mjs';
import { parseRows } from '../shared/rows.mjs';
import { loadReference } from './run.mjs';

const defaultRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../../..',
);
/** Term-wise against Java over the port's ok rows (C1's raw-key mapping). Error rows have no terms and are counted. */
export function javaTermReport(rows, referenceByPath) {
  const total = {
    units: rows.length,
    withTerms: 0,
    noTerms: 0,
    javaKeys: 0,
    equal: 0,
    unequal: 0,
    absent: 0,
    absentByCategory: {},
    unitsAllJavaTermsEqual: 0,
  };
  const unequalTerms = [];
  for (const row of rows) {
    const javaTerms = referenceByPath.get(row.path)?.battleValue?.terms;
    if (
      row.status !== 'ok' ||
      !Object.keys(row.load.terms).length ||
      !javaTerms
    ) {
      total.noTerms++;
      continue;
    }
    total.withTerms++;
    const result = compareTermsToJava(row.load.terms, javaTerms);
    total.javaKeys += result.javaKeys;
    total.equal += result.equal;
    total.unequal += result.unequal;
    total.absent += result.absent;
    for (const [category, count] of Object.entries(result.absentByCategory))
      total.absentByCategory[category] =
        (total.absentByCategory[category] ?? 0) + count;
    if (result.unequal === 0 && result.absent === 0)
      total.unitsAllJavaTermsEqual++;
    for (const term of result.unequalTerms)
      unequalTerms.push({
        family: row.family,
        unitId: row.unitId,
        path: row.path,
        ...term,
      });
  }
  return { summary: total, unequalTerms };
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const { values } = parseArgs({
    args: argv,
    options: {
      rows: { type: 'string' },
      out: { type: 'string' },
      'java-terms': { type: 'boolean', default: false },
    },
  });
  if (!values.rows || !values.out || !values['java-terms'])
    throw new Error('Required: --rows <rows.ndjson> --out <dir> --java-terms');
  const rows = parseRows(fs.readFileSync(values.rows, 'utf8'));
  fs.mkdirSync(values.out, { recursive: true });
  const report = {};
  const reference = (deps.loadReference ?? loadReference)(
    deps.repoRoot ?? defaultRoot,
    path.join(values.out, 'work'),
  );
  const { summary, unequalTerms } = javaTermReport(
    rows,
    new Map(reference.rows.map((row) => [row.path, row])),
  );
  report.javaTerms = summary;
  fs.writeFileSync(
    path.join(values.out, 'java-term-differences.ndjson'),
    unequalTerms.map((d) => JSON.stringify(d) + '\n').join(''),
  );
  fs.writeFileSync(
    path.join(values.out, 'compare-summary.json'),
    JSON.stringify(report, null, 2) + '\n',
  );
  console.log(JSON.stringify(report));
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = await main();
