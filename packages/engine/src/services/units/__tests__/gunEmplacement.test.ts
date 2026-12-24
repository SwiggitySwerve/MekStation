/** Gun emplacements can be looked up and used nowhere. */
import {
  assertCombatFamily,
  assertSkirmishUnitReference,
  familyBattleRefusal,
} from '@/types/unit/CombatUnitFamily';
import {
  indexFamilies,
  LOOK_UP_ONLY_REFUSAL,
  matchesUnitFamily,
} from '@/types/unit/UnitIndex';

import { importBLKDefinition } from '../importBLKDefinition';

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

it('refuses a gun emplacement file in plain words', async () => {
  const result = await importBLKDefinition(CALLIOPE);
  expect(result.success).toBe(false);
  expect(JSON.stringify(result)).toContain(LOOK_UP_ONLY_REFUSAL);
});

it('leaves gun emplacements out of every list of all families', () => {
  expect(indexFamilies({ family: 'all' })).not.toContain('gunemplacements');
  expect(indexFamilies({ family: 'gunemplacements' })).toEqual([
    'gunemplacements',
  ]);
  const unit = { family: 'gunemplacements' } as const;
  expect(matchesUnitFamily(unit, 'all')).toBe(false);
  expect(matchesUnitFamily(unit, 'gunemplacements')).toBe(true);
});

it('refuses every battle entrance in the same words', () => {
  expect(() => assertCombatFamily('gunemplacements')).toThrow(
    LOOK_UP_ONLY_REFUSAL,
  );
  expect(() => assertSkirmishUnitReference('gunemplacements:x')).toThrow(
    LOOK_UP_ONLY_REFUSAL,
  );
  for (const battle of ['campaign', 'hosted'] as const)
    expect(familyBattleRefusal('Calliope', battle, 'gunemplacements')).toBe(
      `Calliope: ${LOOK_UP_ONLY_REFUSAL}`,
    );
});
