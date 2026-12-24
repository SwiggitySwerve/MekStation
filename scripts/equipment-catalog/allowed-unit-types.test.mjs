import assert from 'node:assert/strict';
import { hash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
const {
  isUnitTypeAllowed,
} = require('../../packages/engine/src/services/validation/rules/equipment/EquipmentUnitTypeRuleTypes.ts');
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

test('the pinned applicability manifest has unique nonempty weapon lists', () => {
  assert.equal(source.revision, goalPins.megamek, 'Wrong Java revision');
  assert(entries.length > 0);
  const ids = new Set();
  for (const entry of entries) {
    assert(!ids.has(entry.id), `Duplicate ${entry.id}`);
    ids.add(entry.id);
    assert(
      /^(weapons|electronics)\/[a-z0-9-]+\.json$/.test(entry.file),
      `Unapproved catalog path: ${entry.file}`,
    );
    assert(entry.allowedUnitTypes?.length > 0, `Held empty list: ${entry.id}`);
    assert(entry.allowedUnitTypes.every((type) => unitTypes.includes(type)));
    assert(entry.source.length > 0, `Missing citation: ${entry.id}`);
  }
});

for (const entry of entries) {
  test(`${entry.id} retains pinned applicability in catalog, baseline and runtime`, () => {
    const item = read(resolve(root, entry.file)).items.find(
      (candidate) => candidate.id === entry.id,
    );
    const flags = entry.allowedUnitTypes;
    assert.deepEqual(
      item?.allowedUnitTypes,
      flags,
      `${entry.id} at ${source.revision}: ${entry.source.join(' ')}`,
    );
    const frozen = baseline.find(
      (row) => row.file === entry.file && row.id === entry.id,
    );
    assert(frozen, `Missing baseline: ${entry.id}`);
    assert.deepEqual(frozen.item, item);
    assert.equal(frozen.sha256, hash('sha256', JSON.stringify(item)));
    const electronics = entry.file.startsWith('electronics/');
    const parsed = electronics
      ? loader.getElectronicsById(entry.id)
      : loader.getWeaponById(entry.id);
    assert(parsed, `Loader omitted ${entry.id}`);
    assert.deepEqual(parsed.allowedUnitTypes, flags);
    for (const unitType of unitTypes) {
      const admitted = (
        electronics
          ? loader.searchElectronics({ unitType })
          : loader.searchWeapons({ unitType })
      ).some((candidate) => candidate.id === entry.id);
      assert.equal(admitted, flags.includes(unitType), unitType);
      assert.equal(
        isUnitTypeAllowed(unitType, parsed.allowedUnitTypes),
        flags.includes(unitType),
        `${entry.id} validation on ${unitType}`,
      );
    }
  });
}
