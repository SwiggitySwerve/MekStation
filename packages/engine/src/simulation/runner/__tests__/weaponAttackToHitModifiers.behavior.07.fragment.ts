import {
  UnitType,
  createEnvironmentalConditions,
  MEDIUM_LASER_ID,
  createWeaponAttackState,
  runModifierScenario,
  attackDeclaredPayload,
  expectModifier,
} from './weaponAttackToHitModifiers.behavior.test-helpers';

describe('runAttackPhase to-hit modifier integration', () => {
  it('applies Environmental Specialist light relief to represented ranged light and illumination state', () => {
    const environmentalConditions = createEnvironmentalConditions({
      light: 'glare',
    });
    const withoutSpecialist = attackDeclaredPayload(
      runModifierScenario({ environmentalConditions }),
    );
    const withUnilluminatedTarget = attackDeclaredPayload(
      runModifierScenario({
        environmentalConditions,
        state: createWeaponAttackState({
          attacker: {
            abilities: ['env_specialist'],
            designatedEnvironment: 'light',
          },
          target: {
            isIlluminated: false,
          },
        }),
      }),
    );
    const withoutIlluminationState = attackDeclaredPayload(
      runModifierScenario({
        environmentalConditions,
        state: createWeaponAttackState({
          attacker: {
            abilities: ['env_specialist'],
            designatedEnvironment: 'light',
          },
        }),
      }),
    );
    const illuminatedGlareTarget = attackDeclaredPayload(
      runModifierScenario({
        environmentalConditions,
        state: createWeaponAttackState({
          attacker: {
            abilities: ['env_specialist'],
            designatedEnvironment: 'light',
          },
          target: {
            isIlluminated: true,
          },
        }),
      }),
    );
    const illuminatedPitchBlackTarget = attackDeclaredPayload(
      runModifierScenario({
        environmentalConditions: createEnvironmentalConditions({
          light: 'pitch_black',
        }),
        state: createWeaponAttackState({
          attacker: {
            abilities: ['env_specialist'],
            designatedEnvironment: 'light',
          },
          target: {
            isIlluminated: true,
          },
        }),
      }),
    );

    expect(withoutSpecialist.toHitNumber).toBe(6);
    expect(withUnilluminatedTarget.toHitNumber).toBe(5);
    // Nothing lights the target, so it counts as unlit.
    expect(withoutIlluminationState.toHitNumber).toBe(5);
    expect(illuminatedGlareTarget.toHitNumber).toBe(6);
    expect(illuminatedPitchBlackTarget.toHitNumber).toBe(7);
    expectModifier(withUnilluminatedTarget, {
      name: 'Environmental Specialist (Light)',
      value: -1,
      source: 'spa',
    });
    expectModifier(illuminatedPitchBlackTarget, {
      name: 'Environmental Specialist (Light)',
      value: -1,
      source: 'spa',
    });
    expectModifier(withoutIlluminationState, {
      name: 'Environmental Specialist (Light)',
      value: -1,
      source: 'spa',
    });
    expect(
      illuminatedGlareTarget.modifiers.some(
        (modifier) => modifier.name === 'Environmental Specialist (Light)',
      ),
    ).toBe(false);
  });

  it('threads pilot SPA and quirk to-hit state into AttackDeclared', () => {
    const events = runModifierScenario({
      state: createWeaponAttackState({
        attacker: {
          abilities: ['weapon-specialist'],
          designatedWeaponType: 'Medium Laser',
          unitQuirks: ['improved_targeting_short'],
          weaponQuirks: { [MEDIUM_LASER_ID]: ['accurate'] },
        },
        target: {
          abilities: ['dodge-maneuver'],
          isDodging: true,
        },
      }),
    });
    const payload = attackDeclaredPayload(events);

    expect(payload.toHitNumber).toBe(2);
    expectModifier(payload, {
      name: 'Weapon Specialist',
      value: -2,
      source: 'spa',
    });
    expectModifier(payload, {
      name: 'Dodge Maneuver',
      value: 2,
      source: 'spa',
    });
    expectModifier(payload, {
      name: 'Improved Targeting',
      value: -1,
      source: 'quirk',
    });
    expectModifier(payload, {
      name: 'Accurate Weapon',
      value: -1,
      source: 'quirk',
    });
  });

  it('applies source-backed Dodge Maneuver only for explicit dodging Mek targets', () => {
    const dodgingMekPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            unitType: UnitType.BATTLEMECH,
            abilities: ['dodge_maneuver'],
            isDodging: true,
          },
        }),
      }),
    );
    const notDodgingPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            unitType: UnitType.BATTLEMECH,
            abilities: ['dodge_maneuver'],
            isDodging: false,
          },
        }),
      }),
    );
    const nonMekPayload = attackDeclaredPayload(
      runModifierScenario({
        state: createWeaponAttackState({
          target: {
            unitType: UnitType.VEHICLE,
            abilities: ['dodge_maneuver'],
            isDodging: true,
          },
        }),
      }),
    );

    expect(dodgingMekPayload.toHitNumber).toBe(6);
    expectModifier(dodgingMekPayload, {
      name: 'Dodge Maneuver',
      value: 2,
      source: 'spa',
    });
    expect(notDodgingPayload.toHitNumber).toBe(4);
    expect(nonMekPayload.toHitNumber).toBe(4);
    expect(
      notDodgingPayload.modifiers.some(
        (modifier) => modifier.name === 'Dodge Maneuver',
      ),
    ).toBe(false);
    expect(
      nonMekPayload.modifiers.some(
        (modifier) => modifier.name === 'Dodge Maneuver',
      ),
    ).toBe(false);
  });
});
