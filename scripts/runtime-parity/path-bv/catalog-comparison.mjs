// Measure the force/encounter BV reader on the committed catalog, independently
// of the editor load/reopen captures. Usage from the repository root:
// node --require tsx/cjs scripts/runtime-parity/path-bv/catalog-comparison.mjs <fresh-directory>
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import io from '../../ci/parity-scoreboard-io.cjs';
import { verifyAgainstReference } from '../shared/join.mjs';

export function compareCatalog(entries, joins, references, calculate) {
  assert(joins.length > 0, 'Empty catalog');
  assert.equal(joins.length, entries.length);
  assert.equal(references.length, entries.length);
  const bySource = verifyAgainstReference(joins, references);
  assert.equal(bySource.size, references.length);
  const remaining = new Map(entries.map((entry) => [entry.file, entry]));
  const summary = Object.create(null);
  const rows = joins.map(
    ({ family, path, sha256, catalogFile, catalogBlob }) => {
      const entry = remaining.get(catalogFile);
      assert(
        entry && entry.family === family && entry.blob === catalogBlob,
        'Inconsistent catalog entry: ' + catalogFile,
      );
      remaining.delete(catalogFile);
      const expected = bySource.get(path)?.battleValue?.total;
      assert(Number.isFinite(expected), 'Missing reference BV: ' + path);
      bySource.delete(path);
      const counts = (summary[family] ??= {
        equal: 0,
        different: 0,
        unavailable: 0,
      });
      const identity = {
        family,
        unitId: entry.unit.id,
        path,
        sha256,
        catalogFile,
        catalogBlob,
        expected,
      };
      try {
        const actual = calculate(entry.unit);
        if (!Number.isFinite(actual)) throw new Error('Non-finite BV');
        if (actual === expected) counts.equal++;
        else counts.different++;
        return { ...identity, actual };
      } catch (error) {
        counts.unavailable++;
        return {
          ...identity,
          actual: null,
          reason: String(error.message ?? error),
        };
      }
    },
  );
  assert.equal(remaining.size, 0);
  assert.equal(bySource.size, 0);
  return { rows, summary };
}

async function main(out) {
  if (!out) throw new Error('Supply a fresh output directory');
  const require = createRequire(import.meta.url);
  const {
    readCatalog,
    readCommittedReference,
    catalogFamily,
  } = require('../../ci/committed-catalog-inputs.ts');
  const { joinCatalog } = require('../../ci/committed-catalog-sources.ts');
  const {
    familyOf,
    prepareConstructionValidity,
  } = require('../../unit-parity/vehicle-aero-bv-delta.ts');
  const {
    UNIT_FAMILIES,
  } = require('../../../packages/engine/src/types/unit/UnitIndex.ts');
  const {
    calculateUnitBV,
  } = require('../../../packages/engine/src/utils/construction/bvAdapter.ts');
  const repo = process.cwd();
  fs.mkdirSync(out);
  const catalog = readCatalog(repo, 'HEAD', UNIT_FAMILIES);
  assert.deepEqual(catalog.errors, []);
  const { bytes, references } = readCommittedReference(repo);
  const sources = references.map((row) => ({
    ...row,
    family: catalogFamily(familyOf(row)),
    sourceText: '',
  }));
  const joined = joinCatalog(catalog.entries, sources, references, true, true);
  assert.deepEqual(joined.errors, []);
  // The regular construction comparison initializes both equipment services
  // and verifies that they read the JSON catalog before calculations start.
  await prepareConstructionValidity(['--construction-validity']);
  const { rows, summary } = compareCatalog(
    catalog.entries,
    joined.joins,
    io.parseRows(bytes),
    calculateUnitBV,
  );
  for (const family of UNIT_FAMILIES)
    assert(summary[family], 'No rows for ' + family);
  const lines = rows.map((row) => JSON.stringify(row) + '\n').join('');
  const receipt = {
    catalogCommit: catalog.commit,
    referenceSha256: io.sha256(bytes),
    rowsSha256: io.sha256(Buffer.from(lines)),
    count: rows.length,
    summary,
  };
  fs.writeFileSync(path.join(out, 'rows.ndjson'), lines, { flag: 'wx' });
  fs.writeFileSync(
    path.join(out, 'summary.json'),
    JSON.stringify(receipt, null, 2) + '\n',
    { flag: 'wx' },
  );
  process.stdout.write(JSON.stringify(receipt) + '\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv[2]);
