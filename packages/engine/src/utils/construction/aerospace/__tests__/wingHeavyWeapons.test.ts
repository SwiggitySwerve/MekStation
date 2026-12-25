/**
 * Aerospace wing heavy-weapon cap invariants.
 *
 * Cap rule: floor(tonnage / 10) heavy weapon tons per wing arc on ASF/CF.
 * Heavy weapons: PPC family, all Gauss flavors, AC/20.
 * Small craft are exempt.
 */

import {
  AerospaceArc,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';

import {
  maxHeavyWeaponTonsPerWing,
  validateWingHeavyWeapons,
} from '../wingHeavyWeapons';

describe('validateWingHeavyWeapons (VAL-AERO-WING-HEAVY)', () => {
  it('preserves legitimate 0t wing caps on 5-9t fighters while failing closed on nonpositive chassis tonnage', () => {
    expect(
      maxHeavyWeaponTonsPerWing(5, AerospaceSubType.AEROSPACE_FIGHTER),
    ).toBe(0);
    expect(
      validateWingHeavyWeapons([], 5, AerospaceSubType.AEROSPACE_FIGHTER),
    ).toEqual([]);
    expect(
      validateWingHeavyWeapons(
        [{ arc: AerospaceArc.LEFT_WING, idOrName: 'PPC', tons: 0.5 }],
        5,
        AerospaceSubType.AEROSPACE_FIGHTER,
      ),
    ).toHaveLength(1);

    expect(
      maxHeavyWeaponTonsPerWing(0, AerospaceSubType.AEROSPACE_FIGHTER),
    ).toBeNaN();

    const zeroTonnageErrs = validateWingHeavyWeapons(
      [],
      0,
      AerospaceSubType.AEROSPACE_FIGHTER,
    );
    expect(zeroTonnageErrs).toHaveLength(1);
    expect(zeroTonnageErrs[0].ruleId).toBe('VAL-AERO-WING-HEAVY');
    expect(zeroTonnageErrs[0].message).toMatch(/unavailable/i);
  });
});
