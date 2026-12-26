/** One saved spelling of playtest 3 turns on every rule that belongs to it. */
import type { IUnitGameState } from '@/types/gameplay';

import { UnitType } from '@/types/unit/BattleMechInterfaces';

import { amsMaxShotsPerPhase } from '../amsEligibilityUsage';
import { buildDefaultComponentDamageState } from '../componentDamage';
import { hitEffect } from '../damage/targetHeat';
import { isGyroDestroyedForType } from '../gyroRules';
import { calculatePunchToHit } from '../physicalAttacks/toHitBasic';

describe.each(['playtest_3', 'playtest-3', 'tacops_playtest_3'])(
  'playtest 3 saved as %s',
  (rule) => {
    const optionalRules = [rule];

    it('gives an anti-missile system its second shot', () => {
      expect(amsMaxShotsPerPhase({}, optionalRules)).toBe(2);
    });

    it('lets a heavy-duty gyro survive three hits', () => {
      const damage = { ...buildDefaultComponentDamageState(), gyroHits: 3 };
      expect(isGyroDestroyedForType(damage, 'Heavy Duty')).toBe(true);
      expect(
        isGyroDestroyedForType(damage, 'Heavy Duty', { optionalRules }),
      ).toBe(false);
    });

    it('punches with a claw at no penalty', () => {
      const punch = {
        attackType: 'punch',
        limb: 'leftArm',
        arm: 'left',
        attackerTonnage: 55,
        pilotingSkill: 5,
        componentDamage: buildDefaultComponentDamageState(),
        leftArmHasClaw: true,
      } as const;
      const claws = (rules?: readonly string[]) =>
        calculatePunchToHit({
          ...punch,
          optionalRules: rules,
        }).modifiers.find(({ name }) => name === 'Using Claws')?.value;

      expect(claws()).toBe(1);
      expect(claws(optionalRules)).toBe(0);
    });

    // TWRulesArmor.java:112-120 against CoreRulesArmor.java:96-98.
    it.each([
      ['Heat-Dissipating', 2, 0],
      ['Reflective', 2, 5],
    ])(
      'lets plasma heat through %s armor by its own rule',
      (armor, off, on) => {
        const target = {
          unitType: UnitType.BATTLEMECH,
          armor: { center_torso: 30 },
          armorTypeByLocation: { center_torso: armor },
        } as unknown as IUnitGameState;
        const heat = (rules?: readonly string[]) =>
          hitEffect(
            {
              weaponId: 'plasma-rifle',
              weaponName: 'Plasma Rifle',
              damage: 10,
            },
            target,
            'center_torso',
            () => 5,
            rules,
          ).targetHeat;

        expect(heat()).toBe(off);
        expect(heat(optionalRules)).toBe(on);
      },
    );
  },
);
