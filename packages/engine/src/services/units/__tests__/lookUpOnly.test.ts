/** Gun emplacements, buildings and handheld weapons can be looked up and used nowhere. */
import { getStoreForUnitType } from '@/services/units/unitLoaderService/definitionTypes';
import {
  assertCombatFamily,
  assertSkirmishUnitReference,
  familyBattleRefusal,
} from '@/types/unit/CombatUnitFamily';
import {
  indexFamilies,
  isLookUpOnlyFamily,
  LOOK_UP_ONLY_REFUSAL,
  matchesUnitFamily,
  UNIT_FAMILIES,
} from '@/types/unit/UnitIndex';

import { importBLKDefinition } from '../importBLKDefinition';

const block = (name: string, value: string): string =>
  `<${name}>\n${value}\n</${name}>\n`;

const file = (...blocks: readonly (readonly [string, string])[]): string =>
  blocks.map(([name, value]) => block(name, value)).join('\n');

const LOOK_UP = UNIT_FAMILIES.filter(isLookUpOnlyFamily);

it('holds the three families for look-up only', () => {
  expect(LOOK_UP).toEqual(['gunemplacements', 'buildings', 'handheld']);
});

it.each([
  file(
    ['UnitType', 'GunEmplacement'],
    ['Name', 'Calliope Turret'],
    ['Model', '(2800)'],
    ['year', '2800'],
    ['type', 'IS Level 3'],
    ['GUNS Equipment', 'Large Laser\nLRM 5\nIS Ammo LRM-5'],
    ['turret', '1'],
  ),
  file(
    ['UnitType', 'BuildingEntity'],
    ['Name', 'Medium Laser Gun Emplacement'],
    ['Model', '(3039) (Fusion)'],
    ['year', '3039'],
    ['type', 'IS Level 2'],
    ['armor', '60'],
    ['Level 0 0.0,0.0,0.0 Equipment', 'Medium Laser(ST)'],
  ),
  file(
    ['UnitType', 'HandheldWeapon'],
    ['Name', 'Light Laser Weapon'],
    ['year', '3055'],
    ['type', 'IS Level 4'],
    ['armor', '32'],
    ['Gun Equipment', 'Medium Laser'],
    ['tonnage', '6.0'],
  ),
])('refuses a look-up file in plain words', async (source) => {
  const result = await importBLKDefinition(source);
  expect(result.success).toBe(false);
  expect(JSON.stringify(result)).toContain(LOOK_UP_ONLY_REFUSAL);
});

it.each(LOOK_UP)('leaves %s out of every list of all families', (family) => {
  expect(indexFamilies({ family: 'all' })).not.toContain(family);
  expect(indexFamilies({ family })).toEqual([family]);
  expect(matchesUnitFamily({ family }, 'all')).toBe(false);
  expect(matchesUnitFamily({ family }, family)).toBe(true);
});

it.each(LOOK_UP)('refuses %s at every battle entrance', (family) => {
  expect(() => assertCombatFamily(family)).toThrow(LOOK_UP_ONLY_REFUSAL);
  expect(() => assertSkirmishUnitReference(`${family}:x`)).toThrow(
    LOOK_UP_ONLY_REFUSAL,
  );
  for (const battle of ['campaign', 'hosted'] as const)
    expect(familyBattleRefusal('Calliope', battle, family)).toBe(
      `Calliope: ${LOOK_UP_ONLY_REFUSAL}`,
    );
});

it.each(['Gun Emplacement', 'Building', 'Handheld Weapon'])(
  'gives a %s no customizer editor',
  (unitType) => {
    expect(getStoreForUnitType(unitType)).toBeNull();
  },
);
