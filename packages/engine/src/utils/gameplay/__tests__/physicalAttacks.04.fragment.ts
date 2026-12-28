import {
  makeInput,
  calculateDFADamageToTarget,
  calculateDFADamageToAttacker,
  calculateHandWeaponDamage,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('calculateDFADamageToTarget', () => {
    // MegaMek gates non-biped DFA arm-location talons on the right arm.
    it.each([
      ['a working left leg talon', { leftLegHasTalons: true }, 31],
      [
        'a talon without a working foot actuator',
        { leftLegHasTalons: true, leftFootActuatorPresent: false },
        21,
      ],
      [
        'quad right front leg talons',
        { attackerIsQuad: true, rightArmHasTalons: true },
        31,
      ],
      [
        'quad left front leg talons alone',
        { attackerIsQuad: true, leftArmHasTalons: true },
        21,
      ],
    ])('applies DFA talon damage: %s', (_label, extra, expected) => {
      expect(
        calculateDFADamageToTarget(
          makeInput({ attackerTonnage: 70, attackType: 'dfa', ...extra }),
        ),
      ).toBe(expected);
    });
  });

  describe('calculateDFADamageToAttacker', () => {
    it('should round the total up rather than split it', () => {
      // 50t: ceil(50/5) = 10
      expect(
        calculateDFADamageToAttacker(
          makeInput({ attackerTonnage: 50, attackType: 'dfa' }),
        ),
      ).toBe(10);
      // 65t: ceil(65/5) = 13, not two 6.5-point legs
      expect(
        calculateDFADamageToAttacker(
          makeInput({ attackerTonnage: 65, attackType: 'dfa' }),
        ),
      ).toBe(13);
    });
  });

  describe('sword damage', () => {
    it('should round sword damage up for non-even tonnage', () => {
      // MegaMek ClubAttackAction uses ceil(weight / 10) + 1.
      expect(
        calculateHandWeaponDamage(
          'sword',
          makeInput({ attackerTonnage: 65, attackType: 'sword' }),
        ),
      ).toBe(8);
    });
  });

  describe('mace damage', () => {
    it('should round mace damage up for non-even tonnage', () => {
      expect(
        calculateHandWeaponDamage(
          'mace',
          makeInput({ attackerTonnage: 65, attackType: 'mace' }),
        ),
      ).toBe(17);
    });
  });

  describe('retractable-blade damage', () => {
    it('rounds retractable blade damage up for non-even tonnage', () => {
      expect(
        calculateHandWeaponDamage(
          'retractable-blade',
          makeInput({
            attackerTonnage: 65,
            attackType: 'retractable-blade',
          }),
        ),
      ).toBe(7);
    });
  });

  describe('source-backed constant physical weapon damage', () => {
    it('does not double flail or wrecking ball damage with active TSM', () => {
      const activeTsm = {
        hasTSM: true,
        heat: 9,
      };

      expect(
        calculateHandWeaponDamage(
          'flail',
          makeInput({ ...activeTsm, attackType: 'flail' }),
        ),
      ).toBe(9);
      expect(
        calculateHandWeaponDamage(
          'wrecking-ball',
          makeInput({ ...activeTsm, attackType: 'wrecking-ball' }),
        ),
      ).toBe(8);
    });

    it('applies Melee Specialist and underwater modifiers to constant weapons', () => {
      expect(
        calculateHandWeaponDamage(
          'flail',
          makeInput({
            attackType: 'flail',
            pilotAbilities: ['melee-specialist'],
            attackerWaterDepth: 2,
          }),
        ),
      ).toBe(5);
      // The arm halves the weapon; Melee Specialist is added after that.
      expect(
        calculateHandWeaponDamage(
          'wrecking-ball',
          makeInput({
            attackType: 'wrecking-ball',
            pilotAbilities: ['melee-specialist'],
            attackerWaterDepth: 2,
          }),
        ),
      ).toBe(5);
    });

    it('does not apply Melee Master as flat constant weapon damage', () => {
      expect(
        calculateHandWeaponDamage(
          'flail',
          makeInput({
            attackType: 'flail',
            pilotAbilities: ['melee-master'],
            attackerWaterDepth: 2,
          }),
        ),
      ).toBe(4);
    });
  });
});
