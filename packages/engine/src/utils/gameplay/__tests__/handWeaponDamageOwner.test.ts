/**
 * Equipment data and combat state the same base damage for a hand weapon.
 *
 * MegaMek 48fcb2f64 ClubAttackAction.java:114-150 (getDamageFor) and, for
 * claws, PunchAttackAction.java:395-399.
 */
import { getEquipmentCalculatorService } from '@/services/equipment/EquipmentCalculatorService';
import {
  calculateHandWeaponDamage,
  calculatePunchDamage,
} from '@/utils/gameplay/physicalAttacks';

import { makeInput } from './physicalAttacks.test-helpers';

const punchWithClaw = (input: ReturnType<typeof makeInput>) =>
  calculatePunchDamage({ ...input, arm: 'right', rightArmHasClaw: true });

const hand =
  (weapon: Parameters<typeof calculateHandWeaponDamage>[0]) =>
  (input: ReturnType<typeof makeInput>) =>
    calculateHandWeaponDamage(weapon, input);

// [weapon, combat rule, damage at 20, 45, 55, 75 and 100 tons]
const WEAPONS = [
  ['hatchet', hand('hatchet'), [4, 9, 11, 15, 20]], // :114
  ['sword', hand('sword'), [3, 6, 7, 9, 11]], // :115-116
  ['retractable-blade', hand('retractable-blade'), [2, 5, 6, 8, 10]], // :117-118
  ['mace', hand('mace'), [5, 12, 14, 19, 25]], // :119-120
  ['flail', hand('flail'), [9, 9, 9, 9, 9]], // :124-126
  ['wrecking-ball', hand('wrecking-ball'), [8, 8, 8, 8, 8]], // :147-149
  ['lance', hand('lance'), [4, 9, 11, 15, 20]], // :114, no branch of its own
  ['claws', punchWithClaw, [3, 7, 8, 11, 15]], // PunchAttackAction :399
] as const;
const TONNAGES = [20, 45, 55, 75, 100];

describe.each(WEAPONS)('%s base damage', (id, combat, expected) => {
  it.each(TONNAGES.map((tonnage, i) => [tonnage, expected[i]]))(
    'at %i tons is %i in combat and in the equipment data',
    (tonnage, damage) => {
      expect(combat(makeInput({ attackerTonnage: tonnage }))).toBe(damage);
      expect(
        getEquipmentCalculatorService().calculateProperties(id, { tonnage })
          .damage,
      ).toBe(damage);
    },
  );
});
