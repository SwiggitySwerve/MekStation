import {
  ActuatorType,
  DEFAULT_COMPONENT_DAMAGE,
  makeInput,
  calculatePunchDamage,
  calculateKickDamage,
  calculatePhysicalDamage,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('calculatePunchDamage', () => {
    it('should compute ceil(weight/10) for 75-ton mech', () => {
      expect(calculatePunchDamage(makeInput({ attackerTonnage: 75 }))).toBe(8);
    });

    it.each([
      ['claw on the selected arm', { leftArmHasClaw: true }, 8],
      ['claw on the other arm', { rightArmHasClaw: true }, 6],
      [
        'claw and a destroyed upper arm actuator',
        {
          leftArmHasClaw: true,
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            actuators: { [ActuatorType.UPPER_ARM]: true },
          },
        },
        4,
      ],
    ])(
      'applies source-backed claw punch damage: %s',
      (_label, extra, expected) => {
        expect(
          calculatePunchDamage(
            makeInput({ attackerTonnage: 55, arm: 'left', ...extra }),
          ),
        ).toBe(expected);
      },
    );

    it.each([
      ['upper arm', { [ActuatorType.UPPER_ARM]: true }, 4],
      ['lower arm', { [ActuatorType.LOWER_ARM]: true }, 4],
      // 8 -> floor(8/2)=4 -> floor(4/2)=2
      [
        'upper and lower arm',
        { [ActuatorType.UPPER_ARM]: true, [ActuatorType.LOWER_ARM]: true },
        2,
      ],
    ])(
      'reduces punch damage with the %s destroyed',
      (_label, actuators, expected) => {
        const damage = calculatePunchDamage(
          makeInput({
            attackerTonnage: 80,
            componentDamage: { ...DEFAULT_COMPONENT_DAMAGE, actuators },
          }),
        );
        expect(damage).toBe(expected);
      },
    );

    it('applies Melee Specialist but not Battle Fists to punch damage', () => {
      const damage = calculatePunchDamage(
        makeInput({
          attackerTonnage: 80,
          arm: 'right',
          pilotAbilities: ['melee-specialist'],
          unitQuirks: ['battle_fists_ra'],
        }),
      );

      expect(damage).toBe(9);
    });

    it('does not apply Melee Master as a flat punch damage bonus', () => {
      const damage = calculatePunchDamage(
        makeInput({
          attackerTonnage: 80,
          arm: 'right',
          pilotAbilities: ['melee-master'],
        }),
      );

      expect(damage).toBe(8);
    });

    it('applies Zweihander punch damage only for explicit two-handed declarations', () => {
      const base = {
        attackerTonnage: 80,
        arm: 'right' as const,
        pilotAbilities: ['zweihander'],
      };

      expect(
        calculatePunchDamage(makeInput({ ...base, twoHandedZweihander: true })),
      ).toBe(16);
      expect(calculatePunchDamage(makeInput(base))).toBe(8);
    });

    it('does not apply explicit two-handed punch damage without Zweihander', () => {
      expect(
        calculatePunchDamage(
          makeInput({
            attackerTonnage: 80,
            arm: 'right',
            twoHandedZweihander: true,
          }),
        ),
      ).toBe(8);
    });

    it('applies Zweihander bonus damage to supported physical-weapon declarations', () => {
      for (const attackType of SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES) {
        const baseline = calculatePhysicalDamage(
          makeInput({ attackType, attackerTonnage: 80 }),
        );
        const twoHanded = calculatePhysicalDamage(
          makeInput({
            attackType,
            attackerTonnage: 80,
            pilotAbilities: ['zweihander'],
            twoHandedZweihander: true,
          }),
        );

        expect(twoHanded.targetDamage).toBe(baseline.targetDamage + 8);
      }
    });
  });

  describe('calculateKickDamage', () => {
    it('should compute floor(weight/5) for 73-ton mech', () => {
      // floor(73/5) = 14
      expect(calculateKickDamage(makeInput({ attackerTonnage: 73 }))).toBe(14);
    });

    it.each([
      [
        'working talons on the selected leg',
        { limb: 'leftLeg', leftLegHasTalons: true },
        15,
      ],
      [
        'talons on the other leg only',
        { limb: 'leftLeg', rightLegHasTalons: true },
        10,
      ],
      [
        'no working foot actuator',
        {
          limb: 'leftLeg',
          leftLegHasTalons: true,
          leftFootActuatorPresent: false,
        },
        10,
      ],
      [
        'quad talons on the matching front leg arm location',
        { attackerIsQuad: true, limb: 'rightLeg', rightArmHasTalons: true },
        15,
      ],
      [
        'quad front leg without its foot actuator',
        {
          attackerIsQuad: true,
          limb: 'rightLeg',
          rightArmHasTalons: true,
          rightArmFootActuatorPresent: false,
        },
        10,
      ],
    ] as const)('applies talon kick damage: %s', (_label, extra, expected) => {
      expect(
        calculateKickDamage(
          makeInput({ attackerTonnage: 50, attackType: 'kick', ...extra }),
        ),
      ).toBe(expected);
    });
  });
});
