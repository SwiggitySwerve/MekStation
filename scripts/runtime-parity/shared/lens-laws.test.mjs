// The save lens laws the BattleMech reopen capture measures (L1 documentLosses, L2 saveDrift, L3 viewDrift).
//   node --test scripts/runtime-parity/shared/lens-laws.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import {
  LAW_EXEMPT_KEYS,
  PER_CELL_AND_MOUNT_KEYS,
  documentLosses,
  saveDrift,
  viewDrift,
} from './lens-laws.cjs';

const source = {
  id: 'atlas-as7-d',
  chassis: 'Atlas',
  model: 'AS7-D',
  year: 2755,
  quirks: ['command_mech', 'distracting'],
  armor: { type: 'STANDARD', allocation: { HEAD: 9, CENTER_TORSO: 47 } },
  fluff: { overview: 'text' },
  criticalSlots: { HEAD: ['Life Support', 'Sensors'] },
  equipment: [{ id: 'ac-20', location: 'RIGHT_TORSO' }],
};
const clone = (value) => JSON.parse(JSON.stringify(value));

test('L1 is empty when the save keeps every source leaf, and keys only the save has are allowed', () => {
  const saved = { ...clone(source), schemaVersion: '1.0', isOmni: false };
  assert.deepEqual(documentLosses(source, saved), []);
});

test('L1 names a lost and a changed source leaf, sorted by path', () => {
  const saved = clone(source);
  delete saved.fluff.overview;
  saved.armor.allocation.HEAD = 3;
  saved.quirks = ['command_mech'];
  assert.deepEqual(documentLosses(source, saved), [
    { path: 'armor.allocation.HEAD', change: 'changed' },
    { path: 'fluff.overview', change: 'lost' },
    { path: 'quirks[]', change: 'changed' },
  ]);
});

test('L1 leaves criticalSlots and equipment to the cell and mount facts', () => {
  assert.deepEqual(PER_CELL_AND_MOUNT_KEYS, ['criticalSlots', 'equipment']);
  const saved = { ...clone(source), criticalSlots: {}, equipment: [] };
  assert.deepEqual(documentLosses(source, saved), []);
  // Only the top-level keys: a nested key of the same name is still compared.
  assert.deepEqual(
    documentLosses({ fluff: { equipment: 'x' } }, { fluff: {} }),
    [{ path: 'fluff.equipment', change: 'lost' }],
  );
});

test('the id is the only exempt key, in every law', () => {
  assert.deepEqual(
    LAW_EXEMPT_KEYS.map(({ key }) => key),
    ['id'],
  );
  const fresh = { ...clone(source), id: 'b3c1-uuid' };
  assert.deepEqual(documentLosses(source, fresh), []);
  assert.deepEqual(saveDrift(source, fresh), []);
  assert.deepEqual(
    viewDrift(JSON.stringify({ id: 'a', x: 1 }), JSON.stringify({ x: 1 })),
    [],
  );
  // A key that only starts with "id" is compared.
  assert.deepEqual(documentLosses({ idle: 1 }, {}), [
    { path: 'idle', change: 'lost' },
  ]);
});

test('no default is elided and no spelling is normalised', () => {
  assert.deepEqual(documentLosses({ jumpMP: 0 }, {}), [
    { path: 'jumpMP', change: 'lost' },
  ]);
  assert.deepEqual(documentLosses({ quirks: [] }, {}), [
    { path: 'quirks[]', change: 'lost' },
  ]);
  assert.deepEqual(documentLosses({ isOmni: false }, { isOmni: null }), [
    { path: 'isOmni', change: 'changed' },
  ]);
  assert.deepEqual(
    documentLosses({ techBase: 'IS' }, { techBase: 'INNER_SPHERE' }),
    [{ path: 'techBase', change: 'changed' }],
  );
  // Case only is a difference too: the writer's `Star League` is not the source's `STAR_LEAGUE`.
  assert.deepEqual(documentLosses({ techBase: 'CLAN' }, { techBase: 'Clan' }), [
    { path: 'techBase', change: 'changed' },
  ]);
  assert.deepEqual(documentLosses({ tonnage: 100 }, { tonnage: '100' }), [
    { path: 'tonnage', change: 'changed' },
  ]);
});

test('L2 is exact in both directions and compares criticalSlots and equipment too', () => {
  const d1 = { ...clone(source), schemaVersion: '1.0' };
  assert.deepEqual(saveDrift(d1, clone(d1)), []);
  const d2 = clone(d1);
  d2.equipment.push({ id: 'medium-laser', location: 'HEAD' });
  d2.criticalSlots.HEAD[1] = null;
  delete d2.fluff;
  d2.movement = { enhancements: [] };
  assert.deepEqual(saveDrift(d1, d2), [
    { path: 'criticalSlots.HEAD[]', change: 'changed' },
    { path: 'equipment[]', change: 'changed' },
    { path: 'fluff.overview', change: 'lost' },
    { path: 'movement.enhancements[]', change: 'added' },
  ]);
  // d1 against d2, never the source: a key the first save added and the second keeps is no drift.
  assert.deepEqual(saveDrift({ variant: 'AS7-D' }, { variant: 'AS7-D' }), []);
});

test('L3 compares the two draft fingerprints leaf by leaf, in both directions', () => {
  const v = JSON.stringify({
    tonnage: 100,
    armor: { HEAD: 9 },
    equipment: [{ instanceId: 'equipment-0' }],
  });
  assert.deepEqual(viewDrift(v, v), []);
  const reopened = JSON.stringify({
    tonnage: 100,
    armor: { HEAD: 9, CT: 1 },
    equipment: [],
  });
  assert.deepEqual(viewDrift(v, reopened), [
    { path: 'armor.CT', change: 'added' },
    { path: 'equipment[]', change: 'changed' },
  ]);
  assert.deepEqual(viewDrift(reopened, v), [
    { path: 'armor.CT', change: 'lost' },
    { path: 'equipment[]', change: 'changed' },
  ]);
});
