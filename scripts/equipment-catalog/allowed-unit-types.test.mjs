import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { before, test } from 'node:test';

import source from './allowed-unit-types-source.json' with { type: 'json' };
import {
  appendCatalogField,
  updateBaselineText,
} from './allowed-unit-types.mjs';

const require = createRequire(import.meta.url);
require('tsx/cjs/api').register();
const {
  EquipmentLoaderService,
} = require('../../packages/engine/src/services/equipment/EquipmentLoaderService.ts');
const {
  UnitType,
} = require('../../packages/engine/src/types/unit/BattleMechInterfaces.ts');
const read = (file) => JSON.parse(readFileSync(file, 'utf8'));
const root = resolve('public/data/equipment/official');
const baseline = read(new URL('./baseline.json', import.meta.url));
const loader = new EquipmentLoaderService();
const unitTypes = Object.values(UnitType);
const { goalPins } = read(
  new URL('../../config/reference-policy/derivation.json', import.meta.url),
);
const entries = Object.entries(source.entries).flatMap(([file, ids]) =>
  Object.entries(ids).map(([id, array]) => ({
    id,
    file,
    ...source.arrays[array],
  })),
);

before(async () => {
  const result = await loader.loadOfficialEquipment();
  assert.equal(result.success, true, JSON.stringify(result));
});

test('field insertion preserves inline quantities and rejects ambiguous records', () => {
  const original =
    '{\n  "items": [\n    {\n      "id": "x",\n      "ranges": { "short": 3 },\n      "weight": 1\n    }\n  ]\n}\n';
  const append = (text, id) =>
    appendCatalogField(text, id, 'allowedUnitTypes', ['Infantry']);
  const result = append(original, 'x');
  assert.equal(
    result,
    original.replace(
      '"weight": 1',
      '"weight": 1,\n      "allowedUnitTypes": ["Infantry"]',
    ),
  );
  assert.throws(() => append(original, 'unknown'), /Ambiguous item/);
  assert.throws(() => append(original + original, 'x'), /Ambiguous item/);
});

test('baseline rendering distinguishes weapon and ammunition records sharing an id', () => {
  const weapon = {
    file: 'weapons/ballistic-autocannon.json',
    index: 0,
    id: 'shared',
    sha256: 'weapon-before',
    item: { id: 'shared', weight: 1 },
  };
  const ammo = {
    ...weapon,
    file: 'ammunition/autocannon.json',
    sha256: 'ammo-before',
  };
  const after = {
    ...weapon,
    sha256: 'weapon-after',
    item: { ...weapon.item, allowedUnitTypes: ['Infantry'] },
  };
  const original = JSON.stringify([weapon, ammo], null, 2);
  const rendered = updateBaselineText(original, weapon, after, ['Infantry']);
  assert.deepEqual(JSON.parse(rendered), [after, ammo]);
  assert(
    rendered.includes(
      JSON.stringify(ammo, null, 2)
        .split('\n')
        .slice(1, -1)
        .map((line) => '  ' + line)
        .join('\n'),
    ),
  );
});

test('the pinned applicability manifest has unique nonempty lists', () => {
  assert.equal(source.revision, goalPins.megamek, 'Wrong Java revision');
  assert(entries.length > 0);
  const ids = new Set();
  for (const entry of entries) {
    // A launcher and its ammunition may share an id.
    const key = `${entry.file.split('/')[0]}/${entry.id}`;
    assert(!ids.has(key), `Duplicate ${key}`);
    ids.add(key);
    assert(
      /^(weapons|electronics|ammunition|miscellaneous)\/[a-z0-9-]+\.json$/.test(
        entry.file,
      ),
      `Unapproved catalog path: ${entry.file}`,
    );
    assert(entry.allowedUnitTypes?.length > 0, `Held empty list: ${entry.id}`);
    assert(entry.allowedUnitTypes.every((type) => unitTypes.includes(type)));
    assert(entry.source.length > 0, `Missing citation: ${entry.id}`);
  }
});

test('every other record without a list is named with the reason', () => {
  const named = Object.values(source.withoutList).flatMap((files) =>
    Object.entries(files).flatMap(([file, ids]) =>
      ids.map((id) => `${file}:${id}`),
    ),
  );
  const files = [
    'weapons',
    'electronics',
    'ammunition',
    'miscellaneous',
  ].flatMap((kind) =>
    readdirSync(resolve(root, kind)).map((name) => `${kind}/${name}`),
  );
  const without = files.flatMap((file) =>
    read(resolve(root, file))
      .items.filter((item) => item.allowedUnitTypes === undefined)
      .map((item) => `${file}:${item.id}`),
  );
  assert.deepEqual(named.sort(), without.sort());
});

const LOADED = {
  weapons: (id) => loader.getWeaponById(id),
  electronics: (id) => loader.getElectronicsById(id),
  ammunition: (id) => loader.getAmmunitionById(id),
  miscellaneous: (id) => loader.getMiscEquipmentById(id),
};
/** `cargo` is two records; the one of a single ton has the list. */
const isListed = (entry, item) =>
  item.id === entry.id && item.allowedUnitTypes !== undefined;

for (const entry of entries) {
  test(`${entry.id} retains pinned applicability in catalog, baseline and runtime`, () => {
    const item = read(resolve(root, entry.file)).items.find((candidate) =>
      isListed(entry, candidate),
    );
    const flags = entry.allowedUnitTypes;
    assert.deepEqual(
      item?.allowedUnitTypes,
      flags,
      `${entry.id} at ${source.revision}: ${entry.source.join(' ')}`,
    );
    // The generated registry files have no frozen rows.
    if (!entry.file.endsWith('/java-registry.json')) {
      const frozen = baseline.find(
        (row) => row.file === entry.file && isListed(entry, row.item),
      );
      assert(frozen, `Missing baseline: ${entry.id}`);
      assert.deepEqual(frozen.item, item);
      assert.equal(frozen.sha256, hash('sha256', JSON.stringify(item)));
    }
    const parsed = LOADED[entry.file.split('/')[0]](entry.id);
    assert(parsed, `Loader omitted ${entry.id}`);
    assert.deepEqual(parsed.allowedUnitTypes, flags);
  });
}
