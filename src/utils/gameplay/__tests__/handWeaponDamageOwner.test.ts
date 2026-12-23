/**
 * Equipment data and combat state the same base damage for a hand weapon.
 *
 * MegaMek 48fcb2f64 ClubAttackAction.java:114-150 (getDamageFor) and, for
 * claws, PunchAttackAction.java:395-399.
 */
import { getEquipmentCalculatorService } from '@/services/equipment/EquipmentCalculatorService';
import {
  calculateFlailDamage,
  calculateHatchetDamage,
  calculateLanceDamage,
  calculateMaceDamage,
  calculatePunchDamage,
  calculateRetractableBladeDamage,
  calculateSwordDamage,
  calculateWreckingBallDamage,
} from '@/utils/gameplay/physicalAttacks';

import { makeInput } from './physicalAttacks.test-helpers';

const punchWithClaw = (input: ReturnType<typeof makeInput>) =>
  calculatePunchDamage({ ...input, arm: 'right', rightArmHasClaw: true });

// [weapon, combat rule, damage at 20, 45, 55, 75 and 100 tons]
const WEAPONS = [
  ['hatchet', calculateHatchetDamage, [4, 9, 11, 15, 20]], // :114
  ['sword', calculateSwordDamage, [3, 6, 7, 9, 11]], // :115-116
  ['retractable-blade', calculateRetractableBladeDamage, [2, 5, 6, 8, 10]], // :117-118
  ['mace', calculateMaceDamage, [5, 12, 14, 19, 25]], // :119-120
  ['flail', calculateFlailDamage, [9, 9, 9, 9, 9]], // :124-126
  ['wrecking-ball', calculateWreckingBallDamage, [8, 8, 8, 8, 8]], // :147-149
  ['lance', calculateLanceDamage, [4, 9, 11, 15, 20]], // :114, no branch of its own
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
