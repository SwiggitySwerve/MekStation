import {
  makeInput,
  calculateDFADamageToTarget,
  calculateDFADamageToAttacker,
  calculateFlailDamage,
  calculateSwordDamage,
  calculateMaceDamage,
  calculateRetractableBladeDamage,
  calculateWreckingBallDamage,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('calculateDFADamageToTarget', () => {
    it('applies source-backed talon damage when either DFA leg has working talons', () => {
      expect(
        calculateDFADamageToTarget(
          makeInput({
            attackerTonnage: 70,
            attackType: 'dfa',
            leftLegHasTalons: true,
          }),
        ),
      ).toBe(31);
    });

    it('does not apply DFA talon damage without a working foot actuator', () => {
      expect(
        calculateDFADamageToTarget(
          makeInput({
            attackerTonnage: 70,
            attackType: 'dfa',
            leftLegHasTalons: true,
            leftFootActuatorPresent: false,
          }),
        ),
      ).toBe(21);
    });

    it('applies source-backed quad DFA talon damage from arm-location front legs', () => {
      expect(
        calculateDFADamageToTarget(
          makeInput({
            attackerTonnage: 70,
            attackType: 'dfa',
            attackerIsQuad: true,
            rightArmHasTalons: true,
          }),
        ),
      ).toBe(31);
    });

    it('honors MegaMek non-biped DFA right-arm talon gate for arm-location talons', () => {
      expect(
        calculateDFADamageToTarget(
          makeInput({
            attackerTonnage: 70,
            attackType: 'dfa',
            attackerIsQuad: true,
            leftArmHasTalons: true,
          }),
        ),
      ).toBe(21);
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

  describe('calculateSwordDamage', () => {
    it('should round sword damage up for non-even tonnage', () => {
      // MegaMek ClubAttackAction uses ceil(weight / 10) + 1.
      expect(
        calculateSwordDamage(
          makeInput({ attackerTonnage: 65, attackType: 'sword' }),
        ),
      ).toBe(8);
    });
  });

  describe('calculateMaceDamage', () => {
    it('should round mace damage up for non-even tonnage', () => {
      expect(
        calculateMaceDamage(
          makeInput({ attackerTonnage: 65, attackType: 'mace' }),
        ),
      ).toBe(17);
    });
  });

  describe('calculateRetractableBladeDamage', () => {
    it('rounds retractable blade damage up for non-even tonnage', () => {
      expect(
        calculateRetractableBladeDamage(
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
        calculateFlailDamage(makeInput({ ...activeTsm, attackType: 'flail' })),
      ).toBe(9);
      expect(
        calculateWreckingBallDamage(
          makeInput({ ...activeTsm, attackType: 'wrecking-ball' }),
        ),
      ).toBe(8);
    });

    it('applies Melee Specialist and underwater modifiers to constant weapons', () => {
      expect(
        calculateFlailDamage(
          makeInput({
            attackType: 'flail',
            pilotAbilities: ['melee-specialist'],
            attackerWaterDepth: 2,
          }),
        ),
      ).toBe(5);
      // The arm halves the weapon; Melee Specialist is added after that.
      expect(
        calculateWreckingBallDamage(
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
        calculateFlailDamage(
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
