/** One saved spelling of playtest 3 turns on every rule that belongs to it. */
import { amsMaxShotsPerPhase } from '../amsEligibilityUsage';
import { buildDefaultComponentDamageState } from '../gameSessionAttackResolutionHelpers';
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
  },
);
