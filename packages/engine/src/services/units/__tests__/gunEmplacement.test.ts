import {
  assertCombatFamily,
  assertSkirmishUnitReference,
  familyBattleRefusal,
} from '@/types/unit/CombatUnitFamily';
/** Gun emplacements: BLK import, read-only, no Battle Value, no battles. */
import { calculateUnitBV } from '@/utils/construction/bvAdapter';

import { importBLKDefinition } from '../importBLKDefinition';
import { getUnitDesignExportUnavailableReason } from '../unitDesignExportFormat';
import { isReadOnlyUnitDefinition } from '../unitLoaderService/definitionTypes';
import { assertUnitShape } from '../unitShapeGuard';

const block = (name: string, value: string): string =>
  `<${name}>\n${value}\n</${name}>\n`;

const CALLIOPE = [
  block('UnitType', 'GunEmplacement'),
  block('Name', 'Calliope Turret'),
  block('Model', '(2800)'),
  block('year', '2800'),
  block('type', 'IS Level 3'),
  block('GUNS Equipment', 'Large Laser\nLRM 5\nIS Ammo LRM-5'),
  block('turret', '1'),
].join('\n');

async function imported(source = CALLIOPE) {
  const result = await importBLKDefinition(source);
  if (!result.success) throw new Error(JSON.stringify(result.error));
  return result.data.definition;
}

it('imports a published gun emplacement with no invented facts', async () => {
  const definition = await imported();
  expect(definition).toMatchObject({
    family: 'gunemplacements',
    unitType: 'Gun Emplacement',
    chassis: 'Calliope Turret',
    model: '(2800)',
    year: 2800,
    tonnage: 0,
    isTurret: true,
    equipment: [
      { id: 'large-laser', name: 'Large Laser', location: 'GUNS' },
      { id: 'lrm-5', name: 'LRM 5', location: 'GUNS' },
      { id: 'is-ammo-lrm-5', name: 'IS Ammo LRM-5', location: 'GUNS' },
    ],
  });
  expect(definition).not.toHaveProperty('armor');
  expect(definition).not.toHaveProperty('movement');
  expect(() =>
    assertUnitShape(
      definition,
      { id: definition.id, family: 'gunemplacements' },
      'test',
    ),
  ).not.toThrow();
});

it('has no turret only when the file says a value other than 1', async () => {
  const fixed = CALLIOPE.replace('<turret>\n1', '<turret>\n0');
  expect(await imported(fixed)).toMatchObject({ isTurret: false });
});

it('is read-only and has no Battle Value', async () => {
  const definition = await imported();
  expect(isReadOnlyUnitDefinition(definition)).toBe(true);
  expect(
    getUnitDesignExportUnavailableReason({ unitType: definition.unitType }),
  ).toMatch(/^Gun emplacements are view-only/);
  expect(() => calculateUnitBV(definition)).toThrow(/Gun Emplacement/);
});

it('refuses every battle entrance in its own words', () => {
  const words = /gun emplacements cannot fight yet/i;
  expect(() => assertCombatFamily('gunemplacements')).toThrow(words);
  expect(() => assertSkirmishUnitReference('gunemplacements:x')).toThrow(words);
  for (const battle of ['campaign', 'hosted'] as const)
    expect(familyBattleRefusal('Calliope', battle, 'gunemplacements')).toMatch(
      words,
    );
});
