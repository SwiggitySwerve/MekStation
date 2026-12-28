import {
  ActuatorType,
  DEFAULT_COMPONENT_DAMAGE,
  makeInput,
  canMeleeWeapon,
  type IComponentDamageState,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('canMeleeWeapon', () => {
    // ClubAttackAction.java:409-431 (48fcb2f64): only the shoulder and, for
    // these weapons, the hand can forbid the attack.
    it('allows melee with a destroyed upper or lower arm actuator', () => {
      for (const actuator of [ActuatorType.UPPER_ARM, ActuatorType.LOWER_ARM]) {
        const result = canMeleeWeapon(
          makeInput({
            attackType: 'retractable-blade',
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              actuators: { [actuator]: true },
            },
          }),
        );
        expect(result.allowed).toBe(true);
      }
    });

    // Flails and lances need no working hand actuator.
    it.each([
      ['hatchet', false],
      ['sword', false],
      ['mace', false],
      ['retractable-blade', false],
      ['flail', true],
      ['lance', true],
    ] as const)(
      'gates a %s with the hand destroyed (allowed: %s)',
      (attackType, allowed) => {
        const result = canMeleeWeapon(
          makeInput({
            attackType,
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              actuators: { [ActuatorType.HAND]: true },
            },
          }),
        );
        expect(result.allowed).toBe(allowed);
      },
    );

    it('should disallow if arm fired weapon', () => {
      const result = canMeleeWeapon(
        makeInput({ attackType: 'hatchet', weaponsFiredFromArm: ['ppc-1'] }),
      );
      expect(result.allowed).toBe(false);
    });

    it('disallows arm-mounted melee weapons when No Arms quirk is present', () => {
      const result = canMeleeWeapon(
        makeInput({ attackType: 'hatchet', unitQuirks: ['no_arms'] }),
      );

      expect(result).toMatchObject({
        allowed: false,
        reasonCode: 'NoArmsQuirk',
      });
    });

    it('disallows retractable blade attacks when the blade is not extended', () => {
      const result = canMeleeWeapon(
        makeInput({
          attackType: 'retractable-blade',
          retractableBladeExtended: false,
        }),
      );

      expect(result).toMatchObject({
        allowed: false,
        reasonCode: 'RetractableBladeNotExtended',
      });
    });

    it('treats wrecking balls as torso-mounted physical weapons', () => {
      const result = canMeleeWeapon(
        makeInput({
          attackType: 'wrecking-ball',
          unitQuirks: ['no_arms'],
          weaponsFiredFromArm: ['right-arm-ppc'],
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            actuators: {
              [ActuatorType.SHOULDER]: true,
              [ActuatorType.LOWER_ARM]: true,
              [ActuatorType.HAND]: true,
            },
          },
        }),
      );

      expect(result.allowed).toBe(true);
    });

    const rightHandDestroyed: IComponentDamageState = {
      ...DEFAULT_COMPONENT_DAMAGE,
      actuatorsByLocation: {
        right_arm: { [ActuatorType.HAND]: true },
      },
    };

    it.each([
      [
        'arm location',
        { attackType: 'sword', componentDamage: rightHandDestroyed },
        'leftArm',
        'rightArm',
        'MissingActuator',
      ],
      [
        'missing arm',
        { attackType: 'hatchet', attackerDestroyedLocations: ['left_arm'] },
        'rightArm',
        'leftArm',
        'LimbMissing',
      ],
    ] as const)(
      'gates arm-mounted melee weapons against the selected %s',
      (_label, extra, goodLimb, badLimb, reasonCode) => {
        expect(
          canMeleeWeapon(makeInput({ ...extra, limb: goodLimb })).allowed,
        ).toBe(true);
        expect(
          canMeleeWeapon(makeInput({ ...extra, limb: badLimb })),
        ).toMatchObject({ allowed: false, reasonCode });
      },
    );

    it('disallows flails but allows wrecking balls on quad BattleMechs', () => {
      expect(
        canMeleeWeapon(
          makeInput({ attackType: 'flail', attackerIsQuad: true }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'AttackerQuad',
      });
      expect(
        canMeleeWeapon(
          makeInput({ attackType: 'wrecking-ball', attackerIsQuad: true }),
        ).allowed,
      ).toBe(true);
    });
  });
});
