import {
  ActuatorType,
  DEFAULT_COMPONENT_DAMAGE,
  makeInput,
  calculatePunchDamage,
  calculateKickDamage,
  canPunch,
  canKick,
  applyUnderwaterModifier,
  calculateHandWeaponDamage,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('TSM double damage', () => {
    it.each([
      ['punch with TSM at heat 9', calculatePunchDamage, 9, true, 10],
      ['kick with TSM at heat 9', calculateKickDamage, 9, true, 20],
      ['punch with TSM at heat 8', calculatePunchDamage, 8, true, 5],
      ['punch without TSM at heat 12', calculatePunchDamage, 12, false, 5],
    ])('scales %s', (_label, calculate, heat, hasTSM, expected) => {
      const input = makeInput({ attackerTonnage: 50, hasTSM, heat });
      expect(calculate(input)).toBe(expected);
    });

    // ClubAttackAction.java:185-199 rounds first, then doubles: hatchet
    // floor(70/5), sword ceil(70/10) + 1, mace ceil(70/4), blade ceil(70/10).
    it.each([
      ['hatchet', 10, 28],
      ['sword', 9, 16],
      ['mace', 9, 36],
      ['retractable-blade', 9, 14],
    ] as const)(
      'should double %s damage with TSM at heat 9+',
      (attackType, heat, expected) => {
        expect(
          calculateHandWeaponDamage(
            attackType,
            makeInput({
              attackerTonnage: 70,
              attackType,
              hasTSM: true,
              heat,
            }),
          ),
        ).toBe(expected);
      },
    );
  });

  describe('underwater halving', () => {
    it('should halve punch damage underwater', () => {
      const damage = calculatePunchDamage(
        makeInput({ attackerTonnage: 80, attackerWaterDepth: 2 }),
      );
      expect(damage).toBe(4); // floor(8/2)
    });

    it('should halve kick damage underwater', () => {
      const damage = calculateKickDamage(
        makeInput({ attackerTonnage: 80, attackerWaterDepth: 2 }),
      );
      expect(damage).toBe(8); // floor(16/2)
    });
  });

  describe('applyUnderwaterModifier', () => {
    it('should floor odd halved values', () => {
      expect(applyUnderwaterModifier(7, true)).toBe(3);
    });
  });

  describe('canPunch', () => {
    it('should disallow punch with shoulder destroyed', () => {
      const result = canPunch(
        makeInput({
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            actuators: { [ActuatorType.SHOULDER]: true },
          },
        }),
      );
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('Shoulder');
    });

    it('should disallow punch if arm fired weapon', () => {
      const result = canPunch(makeInput({ weaponsFiredFromArm: ['ml-1'] }));
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('fired');
    });

    it.each([
      [
        'limb selector',
        { limb: 'leftArm', attackerDestroyedLocations: ['left_arm'] },
      ],
      [
        'arm selector',
        { arm: 'right', attackerDestroyedLocations: ['right_arm'] },
      ],
    ] as const)(
      'disallows punch with the selected arm missing (%s)',
      (_label, extra) => {
        expect(canPunch(makeInput(extra))).toMatchObject({
          allowed: false,
          reasonCode: 'LimbMissing',
        });
      },
    );

    it('disallows punch when No Arms quirk is present', () => {
      const result = canPunch(makeInput({ unitQuirks: ['no_arms'] }));

      expect(result).toMatchObject({
        allowed: false,
        reasonCode: 'NoArmsQuirk',
      });
    });

    it('does not apply Low Arms without a source-backed combat resolver', () => {
      const result = canPunch(
        makeInput({ unitQuirks: ['low_arms'], elevationDifference: 1 }),
      );

      expect(result).toMatchObject({
        allowed: true,
      });
    });
  });

  describe('canKick', () => {
    it('should disallow kick when prone', () => {
      const result = canKick(
        makeInput({ attackType: 'kick', attackerProne: true }),
      );
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('prone');
    });

    it('should disallow kick with hip destroyed', () => {
      const result = canKick(
        makeInput({
          attackType: 'kick',
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            actuators: { [ActuatorType.HIP]: true },
          },
        }),
      );
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('Hip');
    });

    it('disallows kick when either leg is missing', () => {
      expect(
        canKick(
          makeInput({
            attackType: 'kick',
            limb: 'leftLeg',
            attackerDestroyedLocations: ['left_leg'],
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'LimbMissing',
      });

      expect(
        canKick(
          makeInput({
            attackType: 'kick',
            limb: 'rightLeg',
            attackerDestroyedLocations: ['left_leg'],
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'LimbMissing',
      });
    });
  });
});
