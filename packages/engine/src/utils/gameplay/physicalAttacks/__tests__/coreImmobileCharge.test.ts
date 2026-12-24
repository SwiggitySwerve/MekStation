import { describe, expect, it } from '@jest/globals';

import { CORE_IMMOBILE_CHARGE } from '@/utils/gameplay/coreRules';

import { makeInput } from '../../__tests__/physicalAttacks.test-helpers';
import { calculateChargeToHit, calculateDFAToHit } from '../toHitBasic';

// CoreRulesPhysical.java getPilotDiffModifier.
describe.each([
  ['charge', calculateChargeToHit],
  ['dfa', calculateDFAToHit],
] as const)('%s at an immobile target', (attackType, toHit) => {
  const difference = (optionalRules: readonly string[], immobile = true) =>
    toHit(
      makeInput({
        attackType,
        pilotingSkill: 6,
        targetPilotingSkill: 5,
        targetImmobile: immobile,
        optionalRules,
      }),
    ).modifiers.find(({ name }) => name === 'Piloting skill differential')
      ?.value;

  it('compares the two piloting skills without the switch', () => {
    expect(difference([])).toBe(1);
  });

  it("counts the target's piloting as 4 under the Core house rule", () => {
    expect(difference([CORE_IMMOBILE_CHARGE])).toBe(2);
    expect(difference([CORE_IMMOBILE_CHARGE], false)).toBe(1);
  });
});
