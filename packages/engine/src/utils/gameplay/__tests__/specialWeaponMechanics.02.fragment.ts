import {
  getArtemisIVBonus,
  getPrototypeArtemisIVBonus,
  getArtemisVBonus,
  getNarcBonus,
  calculateClusterModifiers,
  type ITargetStatusFlags,
  type IWeaponEquipmentFlags,
} from '../specialWeaponMechanics';

describe('Special Weapon Mechanics', () => {
  // =========================================================================
  // 13.5: Artemis IV/V
  // =========================================================================
  describe('Artemis IV/V Bonus', () => {
    it.each<
      [
        string,
        (e: IWeaponEquipmentFlags, t: ITargetStatusFlags) => number,
        IWeaponEquipmentFlags,
        number,
      ]
    >([
      ['+2 for Artemis IV', getArtemisIVBonus, { hasArtemisIV: true }, 2],
      [
        '+1 for prototype Artemis IV',
        getPrototypeArtemisIVBonus,
        { hasPrototypeArtemisIV: true },
        1,
      ],
      ['+3 for Artemis V', getArtemisVBonus, { hasArtemisV: true }, 3],
    ])('should return %s equipped', (_label, bonus, equipment, expected) => {
      expect(bonus(equipment, {})).toBe(expected);
    });

    it('should return 0 if not equipped', () => {
      const equipment: IWeaponEquipmentFlags = {};
      const target: ITargetStatusFlags = {};

      expect(getArtemisIVBonus(equipment, target)).toBe(0);
      expect(getArtemisVBonus(equipment, target)).toBe(0);
    });

    it('Artemis IV should be nullified by ECM', () => {
      const equipment: IWeaponEquipmentFlags = { hasArtemisIV: true };
      const target: ITargetStatusFlags = { ecmProtected: true };

      expect(getArtemisIVBonus(equipment, target)).toBe(0);
    });

    // MegaMek 48fcb2f64 LRMHandler.java:249-343: linked Artemis guidance
    // takes the first branch of the guidance chain, so a Narc beacon is
    // never reached even when flight-path ECM cancels the Artemis bonus.
    it('Artemis IV nullified by flight-path ECM gives no NARC fallback', () => {
      const result = calculateClusterModifiers(
        'lrm-15',
        { hasArtemisIV: true },
        {
          flightPathEcmAffected: true,
          narcedTarget: true,
        },
      );

      expect(result.artemisBonus).toBe(0);
      expect(result.narcBonus).toBe(0);
      expect(result.total).toBe(0);
    });

    it('Artemis V should be nullified by ECM', () => {
      const equipment: IWeaponEquipmentFlags = { hasArtemisV: true };
      const target: ITargetStatusFlags = { ecmProtected: true };

      expect(getArtemisVBonus(equipment, target)).toBe(0);
    });

    it('Artemis IV/V should not apply to indirect fire', () => {
      const equipment: IWeaponEquipmentFlags = {
        hasArtemisIV: true,
        hasPrototypeArtemisIV: true,
        hasArtemisV: true,
      };
      const target: ITargetStatusFlags = { isIndirectFire: true };

      expect(getArtemisIVBonus(equipment, target)).toBe(0);
      expect(getPrototypeArtemisIVBonus(equipment, target)).toBe(0);
      expect(getArtemisVBonus(equipment, target)).toBe(0);
    });

    it('Artemis IV/prototype IV/V should be nullified by attacker stealth', () => {
      const target: ITargetStatusFlags = { attackerStealthActive: true };

      expect(getArtemisIVBonus({ hasArtemisIV: true }, target)).toBe(0);
      expect(
        getPrototypeArtemisIVBonus({ hasPrototypeArtemisIV: true }, target),
      ).toBe(0);
      expect(getArtemisVBonus({ hasArtemisV: true }, target)).toBe(0);
    });

    it('cluster modifiers suppress Artemis while attacker stealth is active', () => {
      const result = calculateClusterModifiers(
        'lrm-15',
        { hasArtemisIV: true },
        { attackerStealthActive: true },
      );

      expect(result.artemisBonus).toBe(0);
      expect(result.total).toBe(0);
    });
  });

  // =========================================================================
  // 13.6: Narc/iNarc Beacon
  // =========================================================================
  describe('Narc Beacon Bonus', () => {
    it.each<[string, ITargetStatusFlags, number]>([
      ['should return +2 for narced target', { narcedTarget: true }, 2],
      ['should return 0 for non-narced target', {}, 0],
      [
        'should be nullified by ECM',
        { narcedTarget: true, ecmProtected: true },
        0,
      ],
      [
        'should not apply the cluster bonus during indirect fire',
        { narcedTarget: true, isIndirectFire: true },
        0,
      ],
    ])('%s', (_label, target, bonus) => {
      expect(getNarcBonus(target)).toBe(bonus);
    });
  });
});
