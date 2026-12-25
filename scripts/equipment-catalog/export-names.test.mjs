import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import facts from './export-name-facts.json' with { type: 'json' };
import { exportedItems, unknownItems } from './export-names.mjs';

const { goalPins } = JSON.parse(
  readFileSync(
    new URL('../../config/reference-policy/derivation.json', import.meta.url),
    'utf8',
  ),
);
const SIDE = { INNER_SPHERE: 'IS', CLAN: 'CLAN' };

/** Read as the right item, of which our record says something else. */
const KNOWN_DIFFERENCES = [
  'equipment ba-myomer-booster: 0 t, MegaMek 0.08333333333333333 t',
  'equipment clan-lrm-1: 0.2 t, MegaMek 0.4 t',
  'equipment clan-srm-1: 0.25 t, MegaMek 0 t',
  'equipment clan-srm-3: 0.75 t, MegaMek 0 t',
  'equipment clan-srm-5: 1.25 t, MegaMek 0 t',
  'equipment coolant-pod: MegaMek ammunition',
];

const keyOf = ({ kind, item }) => `${kind} ${item.id}`;
const typeOf = ({ name }) => facts.types[facts.names[name]];

test('the facts were recorded for the pinned MegaMek and for every name', () => {
  assert.equal(facts.revision, goalPins.megamek);
  const missing = exportedItems.filter(({ name }) => !(name in facts.names));
  assert.deepEqual(missing.map(keyOf), [], 'record them: export-names.mjs');
});

test('the table names each record MegaMek has no item for, and no other', () => {
  const unknown = exportedItems.filter(({ name }) => !facts.names[name]);
  assert.deepEqual(
    Object.fromEntries(unknown.map(({ item }) => [item.id, item.name])),
    unknownItems,
  );
});

test('a name means the same item on every unit; a bin of both sides follows the unit', () => {
  for (const entry of exportedItems) {
    const read = facts.names[entry.name];
    if (!Array.isArray(read)) continue;
    assert.equal(entry.item.techBase, 'BOTH', keyOf(entry));
    const isClan = read.map((id) => facts.types[id][1] === 'CLAN');
    assert.deepEqual(isClan, [false, true, false, false, false, true]);
  }
});

test('MegaMek reads each name as the item of the catalog record', () => {
  const differences = exportedItems.flatMap((entry) => {
    const type = typeOf(entry);
    if (!type) return [];
    const [kind, side, weight] = type;
    const { item } = entry;
    const key = keyOf(entry);
    return [
      kind !== entry.kind && `${key}: MegaMek ${kind}`,
      side !== 'ALL' &&
        side !== SIDE[item.techBase] &&
        `${key}: ${item.techBase}, MegaMek ${side}`,
      weight !== null &&
        Math.abs(weight - item.weight) > 1e-6 &&
        `${key}: ${item.weight} t, MegaMek ${weight} t`,
    ].filter(Boolean);
  });
  assert.deepEqual(differences.sort(), KNOWN_DIFFERENCES);
});
