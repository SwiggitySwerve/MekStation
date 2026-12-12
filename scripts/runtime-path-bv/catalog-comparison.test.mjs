import assert from 'node:assert/strict';
import test from 'node:test';

import { compareCatalog } from './catalog-comparison.mjs';

const entries = ['infantry', 'vehicles', 'battlearmor'].map((family, i) => ({
  family,
  file: family + '/shared.json',
  blob: 'blob' + i,
  unit: { id: 'shared', points: 20 + i },
}));
const joins = entries.map(({ family, file, blob }) => ({
  family,
  catalogFile: file,
  catalogBlob: blob,
  path: family + '/shared.blk',
  sha256: family,
}));
const refs = joins.map(({ path, sha256 }) => ({
  path,
  sha256,
  battleValue: { total: 20 },
}));

test('joins by verified source and catalog file even when local IDs collide', () => {
  const { rows, summary } = compareCatalog(
    entries,
    [...joins].reverse(),
    refs,
    (unit) => {
      if (unit.points === 22) throw new Error('missing construction fact');
      return unit.points;
    },
  );
  assert.equal(summary.infantry.equal, 1);
  assert.equal(summary.vehicles.different, 1);
  assert.equal(summary.battlearmor.unavailable, 1);
  assert.equal(rows.find((r) => r.family === 'vehicles').actual, 21);
  assert.equal(
    rows.find((r) => r.family === 'battlearmor').reason,
    'missing construction fact',
  );
});

test('never counts missing values, corrupt identities or an empty population as agreement', () => {
  const run = (list, links, expected) =>
    compareCatalog(list, links, expected, () => 20);
  assert.throws(() => run([], [], []));
  assert.throws(() => run(entries, joins, refs.slice(1)));
  assert.throws(() => run(entries, joins, [refs[1], refs[1], refs[2]]));
  assert.throws(() =>
    run(
      entries,
      joins,
      refs.map((r) => ({ ...r, sha256: 'changed' })),
    ),
  );
  assert.throws(() =>
    run(
      entries,
      joins.map((j) => ({ ...j, catalogBlob: 'changed' })),
      refs,
    ),
  );
  assert.throws(() =>
    run(
      entries,
      joins.map((j) => ({ ...j, family: 'infantry' })),
      refs,
    ),
  );
  assert.throws(() => run(entries, [joins[0], joins[0], joins[2]], refs));
  assert.throws(() =>
    run(
      entries,
      joins,
      refs.map((r) => ({ ...r, battleValue: {} })),
    ),
  );
});
