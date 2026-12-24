import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { makeTempFolder } from '../../../packages/engine/src/test-utils/tempFolders.ts';
import { bvTermDrift, main, summarizeTermDrift } from './term-drift.mjs';

// Black Lanner F's left arm in the superseded reopen-working-41 rows: the same two Clan light MG
// arrays before and after save, re-linked on reopen (6 guns split 4 + 2 instead of 3 + 3). Each array
// is 0.67 x its linked guns (MegaMek 48fcb2f64 BVCalculator.java:807-816), so the sum and the BV
// total are unchanged while each array's term moves. The ids also change from the catalog's generic
// ids to the tech-specific ones.
const lannerBefore = {
  armorBV: 382.5,
  'weapon.0.LA.light-machine-gun': 5,
  'weapon.1.LA.light-machine-gun': 5,
  'weapon.6.LA.light-machine-gun-array': 10.05,
  'weapon.7.LA.light-machine-gun-array': 10.05,
};
const lannerAfter = {
  armorBV: 382.5,
  'weapon.0.LA.clan-light-machine-gun': 5,
  'weapon.1.LA.clan-light-machine-gun': 5,
  'weapon.6.LA.lmga': 13.4,
  'weapon.7.LA.lmga': 6.7,
};

test('an array re-linked on reopen is changed per mount even though its id is an alias and the sum is equal', () => {
  const drift = bvTermDrift(lannerBefore, lannerAfter);
  assert.deepEqual(drift.mounts.changed, [
    {
      mount: 'weapon.6.LA',
      before: { id: 'light-machine-gun-array', value: 10.05 },
      after: { id: 'lmga', value: 13.4 },
    },
    {
      mount: 'weapon.7.LA',
      before: { id: 'light-machine-gun-array', value: 10.05 },
      after: { id: 'lmga', value: 6.7 },
    },
  ]);
  assert.deepEqual(drift.mounts.lost, []);
  assert.deepEqual(drift.mounts.added, []);
  // A changed id with an equal value is a relabel: visible, never lost + added, never drift.
  assert.deepEqual(drift.mounts.relabelled, [
    {
      mount: 'weapon.0.LA',
      from: 'light-machine-gun',
      to: 'clan-light-machine-gun',
      value: 5,
    },
    {
      mount: 'weapon.1.LA',
      from: 'light-machine-gun',
      to: 'clan-light-machine-gun',
      value: 5,
    },
  ]);
  assert.deepEqual(drift.otherTerms, []);
  assert.equal(drift.drifted, true);
});

test('identical terms and pure relabels are not drift', () => {
  assert.equal(bvTermDrift(lannerBefore, lannerBefore).drifted, false);
  const relabelOnly = bvTermDrift(
    { 'weapon.0.LA.er-medium-laser': 108 },
    { 'weapon.0.LA.clan-er-medium-laser': 108 },
  );
  assert.equal(relabelOnly.drifted, false);
  assert.equal(relabelOnly.mounts.relabelled.length, 1);
});

test('lost and added mounts, and non-weapon term changes, are listed with their values', () => {
  const drift = bvTermDrift(
    {
      armorBV: 100,
      gyroBV: 20,
      'ammo.available.MG:1': 0.5,
      'weapon.0.RA.medium-laser': 46,
      'weapon.1.RA.small-laser': 9,
    },
    {
      armorBV: 100,
      gyroBV: 10,
      'ammo.available.MG:2': 0.5,
      'weapon.0.RA.medium-laser': 46,
      'weapon.2.LT.small-laser': 9,
    },
  );
  assert.deepEqual(drift.mounts.lost, [
    { mount: 'weapon.1.RA', id: 'small-laser', value: 9 },
  ]);
  assert.deepEqual(drift.mounts.added, [
    { mount: 'weapon.2.LT', id: 'small-laser', value: 9 },
  ]);
  assert.deepEqual(drift.otherTerms, [
    { key: 'ammo.available.MG:1', before: 0.5, after: null },
    { key: 'ammo.available.MG:2', before: null, after: 0.5 },
    { key: 'gyroBV', before: 20, after: 10 },
  ]);
  assert.equal(drift.drifted, true);
});

test('a mount key the term names twice is reported, not silently merged', () => {
  const drift = bvTermDrift(
    { 'weapon.0.LA.a': 1, 'weapon.0.LA.b': 2 },
    { 'weapon.0.LA.a': 1, 'weapon.0.LA.b': 2 },
  );
  assert.deepEqual(drift.ambiguous, [
    {
      side: 'before',
      mount: 'weapon.0.LA',
      keys: ['weapon.0.LA.a', 'weapon.0.LA.b'],
    },
    {
      side: 'after',
      mount: 'weapon.0.LA',
      keys: ['weapon.0.LA.a', 'weapon.0.LA.b'],
    },
  ]);
  assert.equal(drift.drifted, true);
});

const row = (unitId, before, after, status = 'ok') =>
  status === 'ok'
    ? {
        unitId,
        family: 'battlemechs',
        status,
        reopen: { before: { terms: before }, after: { terms: after } },
      }
    : { unitId, family: 'battlemechs', status, error: { stage: 'x' } };

test('summarizeTermDrift counts drift and relabels and names drifted units only', () => {
  const { summary, units } = summarizeTermDrift([
    row('black-lanner-f', lannerBefore, lannerAfter),
    row('same', lannerBefore, lannerBefore),
    row(
      'relabel',
      { 'weapon.0.LA.mga': 10.05 },
      { 'weapon.0.LA.ismga': 10.05 },
    ),
    row('broken', null, null, 'error'),
  ]);
  assert.deepEqual(summary, {
    units: 4,
    compared: 3,
    skippedErrorRows: 1,
    unitsWithDrift: 1,
    mounts: { changed: 2, lost: 0, added: 0, relabelled: 3, ambiguous: 0 },
    unitsWithMountDrift: 1,
    otherTerms: 0,
    unitsWithOtherTermDrift: 0,
    unitsWithRelabels: 2,
    relabelPairs: {
      'light-machine-gun -> clan-light-machine-gun': 2,
      'mga -> ismga': 1,
    },
  });
  assert.deepEqual(
    units.map((u) => u.unitId),
    ['black-lanner-f'],
  );
  assert.equal(units[0].mounts.changed.length, 2);
  assert.equal('relabelled' in units[0].mounts, false);
});

test('the CLI reads a rows file read-only and exits 1 only when a unit drifted', async () => {
  const dir = makeTempFolder('term-drift-');
  const write = (name, rows) => {
    const file = path.join(dir, name);
    fs.writeFileSync(file, rows.map((r) => JSON.stringify(r) + '\n').join(''));
    return file;
  };
  const drifted = write('drift.ndjson', [
    row('black-lanner-f', lannerBefore, lannerAfter),
  ]);
  const clean = write('clean.ndjson', [
    row('same', lannerBefore, lannerBefore),
  ]);
  const out = [];
  const log = (s) => out.push(s);
  assert.equal(await main(['--rows', drifted], { log }), 1);
  assert.equal(JSON.parse(out.pop()).summary.unitsWithDrift, 1);
  assert.equal(await main(['--rows', clean], { log }), 0);
  assert.equal(JSON.parse(out.pop()).summary.unitsWithDrift, 0);
  assert.equal(fs.readdirSync(dir).length, 2);
});
