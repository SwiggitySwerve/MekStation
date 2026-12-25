import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { makeTempFolder } from '../../../packages/engine/src/test-utils/tempFolders.ts';
import {
  closeEnough,
  compareTermsToJava,
  diffTerms,
} from '../shared/compare.mjs';
import { serializeRows } from '../shared/rows.mjs';
import { javaTermReport, main } from './compare.mjs';
import { capturedToRow } from './report.mjs';

const hex = (c, n = 64) => c.repeat(n);
const record = (
  id,
  {
    bv = 1000,
    validity = 'valid',
    terms = { armorBV: 360, weaponBV: 100 },
    issues = [],
  } = {},
) => ({
  unitId: id,
  family: 'battlemechs',
  path: `meks/${id}.mtf`,
  sha256: hex('a'),
  catalog: {
    path: `public/data/units/battlemechs/x/${id}.json`,
    blob: hex('1', 40),
  },
  error: null,
  infrastructure: false,
  observed: {
    bv,
    validity,
    weight: 50,
    allocatedWeight: 50,
    mp: { walk: 4, run: 6, jump: 0 },
  },
  terms,
  issues,
});
const ids = ['alpha', 'beta', 'gamma'];
const portRows = (overrides = {}) =>
  ids.map((id) => capturedToRow(record(id, overrides[id])));

test('shared rules: terms within C1 tolerance, absent is never a match', () => {
  assert.equal(closeEnough(566.3874999999999, 566.3875), true);
  assert.equal(closeEnough(1000, 1001), false);
  assert.equal(closeEnough(undefined, 0), false);
  assert.deepEqual(diffTerms({ a: 1, b: 2 }, { a: 1, b: 2 }), []);
  assert.deepEqual(diffTerms({ a: 1, b: 2 }, { a: 1, c: 3 }), [
    { key: 'b', a: 2, b: null },
    { key: 'c', a: null, b: 3 },
  ]);
  const java = compareTermsToJava(
    { armorBV: 360, structureBV: 41, 'weapon.0.LA.heavy-ppc': 370 },
    {
      armorBV: 360,
      structureBV: 40,
      'weapon.6.LA.Heavy PPC': 370,
      label: 'text',
    },
  );
  assert.deepEqual(
    [java.javaKeys, java.equal, java.unequal, java.absent],
    [3, 1, 1, 1],
  );
  assert.deepEqual(java.absentByCategory, { weapon: 1 });
  assert.deepEqual(java.unequalTerms, [
    { key: 'structureBV', observed: 41, java: 40 },
  ]);
});

test('java terms: C1 raw-key mapping over the port rows, error rows counted not skipped', () => {
  const rows = [
    capturedToRow(
      record('alpha', {
        terms: { armorBV: 360, structureBV: 40, 'weapon.0.LA.heavy-ppc': 370 },
      }),
    ),
    capturedToRow(record('beta', { terms: { armorBV: 361, structureBV: 40 } })),
    capturedToRow({
      ...record('gamma'),
      observed: null,
      terms: null,
      issues: null,
      error: { stage: 'open', name: 'E', message: 'm' },
    }),
  ];
  const javaTerms = {
    armorBV: 360,
    structureBV: 40,
    'weapon.6.LA.Heavy PPC': 370,
  };
  const reference = new Map(
    ids.map((id) => [`meks/${id}.mtf`, { battleValue: { terms: javaTerms } }]),
  );
  const { summary, unequalTerms } = javaTermReport(rows, reference);
  assert.deepEqual(
    [
      summary.units,
      summary.withTerms,
      summary.noTerms,
      summary.javaKeys,
      summary.equal,
      summary.unequal,
      summary.absent,
      summary.unitsAllJavaTermsEqual,
    ],
    [3, 2, 1, 6, 3, 1, 2, 0],
  );
  assert.deepEqual(summary.absentByCategory, { weapon: 2 });
  assert.deepEqual(
    unequalTerms.map((t) => [t.unitId, t.key, t.observed, t.java]),
    [['beta', 'armorBV', 361, 360]],
  );
});

test('main writes the java terms report and requires the flag', async () => {
  const dir = makeTempFolder('rpbv-cmp-');
  const write = (name, text) => {
    fs.writeFileSync(path.join(dir, name), text);
    return path.join(dir, name);
  };
  const rowsFile = write('rows.ndjson', serializeRows(portRows()));
  const quiet = async (fn) => {
    const { log } = console;
    console.log = () => {};
    try {
      return await fn();
    } finally {
      console.log = log;
    }
  };
  // Java terms mode alone never fails the run: those counts are the measurement.
  const reference = {
    rows: ids.map((id) => ({
      path: `meks/${id}.mtf`,
      battleValue: { terms: { armorBV: 1 } },
    })),
  };
  assert.equal(
    await quiet(() =>
      main(
        ['--rows', rowsFile, '--java-terms', '--out', path.join(dir, 'java')],
        { loadReference: () => reference },
      ),
    ),
    0,
  );
  assert.equal(
    JSON.parse(
      fs.readFileSync(path.join(dir, 'java/compare-summary.json'), 'utf8'),
    ).javaTerms.unequal,
    3,
  );
  await assert.rejects(
    () => main(['--rows', rowsFile, '--out', path.join(dir, 'none')]),
    /Required/,
  );
});
