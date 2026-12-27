import {
  ActuatorType,
  UnitType,
  DEFAULT_COMPONENT_DAMAGE,
  makeInput,
  calculatePunchDamage,
  calculatePunchToHit,
  canDFA,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    it('disallows DFA by a stuck attacker before jump/prone gates', () => {
      expect(
        canDFA(
          makeInput({
            attackType: 'dfa',
            attackerJumpedThisTurn: true,
            attackerProne: true,
            attackerStuck: true,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'AttackerStuck',
      });
    });

    it.each([
      [
        'using mechanical jump boosters',
        { attackerUsedMechanicalJumpBooster: true },
        'MechanicalJumpBooster',
      ],
      [
        'by infantry-family attackers',
        { attackerUnitType: 'Battle Armor' },
        'AttackerInfantry',
      ],
      [
        'against DropShip targets',
        { targetUnitType: UnitType.DROPSHIP, targetMovementComplete: true },
        'TargetDropShip',
      ],
    ])('disallows DFA %s', (_label, extra, reasonCode) => {
      expect(
        canDFA(
          makeInput({
            attackType: 'dfa',
            attackerJumpedThisTurn: true,
            ...extra,
          }),
        ),
      ).toMatchObject({ allowed: false, reasonCode });
    });

    it.each([
      [4, { allowed: true }],
      [5, { allowed: false, reasonCode: 'ElevationMismatch' }],
    ])(
      'reaches an airborne VTOL/WIGE target %i levels up only within jump MP',
      (elevationDifference, expected) => {
        expect(
          canDFA(
            makeInput({
              attackType: 'dfa',
              attackerJumpedThisTurn: true,
              attackerHeight: 1,
              attackerJumpMP: 3,
              elevationDifference,
              targetIsAirborne: true,
              targetIsAirborneVTOLorWIGE: true,
              targetMovementComplete: true,
            }),
          ),
        ).toMatchObject(expected);
      },
    );
  });

  describe('calculatePunchToHit', () => {
    it('should use piloting skill as base', () => {
      const result = calculatePunchToHit(makeInput({ pilotingSkill: 5 }));
      expect(result.baseToHit).toBe(5);
      expect(result.finalToHit).toBe(5);
      expect(result.allowed).toBe(true);
    });

    it('applies Melee Specialist as a physical attack to-hit modifier', () => {
      const result = calculatePunchToHit(
        makeInput({ pilotingSkill: 5, pilotAbilities: ['melee-specialist'] }),
      );

      expect(result.finalToHit).toBe(4);
      expect(result.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Melee Specialist',
          value: -1,
          source: 'spa',
        }),
      );
    });

    it('applies matching Battle Fists as a punch to-hit modifier', () => {
      const result = calculatePunchToHit(
        makeInput({
          pilotingSkill: 5,
          arm: 'right',
          unitQuirks: ['battle_fists_ra'],
        }),
      );

      expect(result.finalToHit).toBe(4);
      expect(result.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Battle Fists',
          value: -1,
          source: 'quirk',
        }),
      );
    });

    it('does not apply Battle Fists without a working matching hand actuator', () => {
      expect(
        calculatePunchToHit(
          makeInput({
            pilotingSkill: 5,
            arm: 'right',
            unitQuirks: ['battle_fists_ra'],
            handActuatorPresent: false,
          }),
        ).finalToHit,
      ).toBe(5);
      expect(
        calculatePunchToHit(
          makeInput({
            pilotingSkill: 5,
            arm: 'right',
            unitQuirks: ['battle_fists_la'],
          }),
        ).finalToHit,
      ).toBe(5);
    });

    it.each([
      ['upper arm', ActuatorType.UPPER_ARM, 7],
      ['lower arm', ActuatorType.LOWER_ARM, 7],
      ['hand', ActuatorType.HAND, 6],
    ])(
      'should penalize a destroyed %s actuator',
      (_label, actuator, finalToHit) => {
        const result = calculatePunchToHit(
          makeInput({
            pilotingSkill: 5,
            componentDamage: {
              ...DEFAULT_COMPONENT_DAMAGE,
              actuators: { [actuator]: true },
            },
          }),
        );
        expect(result.finalToHit).toBe(finalToHit);
      },
    );

    it('adds the source-backed claw punch modifier for the selected arm', () => {
      const result = calculatePunchToHit(
        makeInput({
          pilotingSkill: 5,
          arm: 'left',
          leftArmHasClaw: true,
        }),
      );

      expect(result.finalToHit).toBe(6);
      expect(result.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Using Claws',
          value: 1,
          source: 'physical-equipment',
        }),
      );
    });

    it('removes only the claw punch to-hit modifier when PLAYTEST_3 is enabled', () => {
      const toHit = calculatePunchToHit(
        makeInput({
          pilotingSkill: 5,
          arm: 'left',
          leftArmHasClaw: true,
          optionalRules: ['PLAYTEST_3'],
        }),
      );
      const damage = calculatePunchDamage(
        makeInput({
          attackerTonnage: 55,
          arm: 'left',
          leftArmHasClaw: true,
          optionalRules: ['PLAYTEST_3'],
        }),
      );

      expect(toHit.finalToHit).toBe(5);
      expect(toHit.modifiers).toContainEqual(
        expect.objectContaining({
          name: 'Using Claws',
          value: 0,
          source: 'physical-equipment',
        }),
      );
      expect(damage).toBe(8);
    });

    it('uses claws instead of a destroyed hand actuator modifier', () => {
      const result = calculatePunchToHit(
        makeInput({
          pilotingSkill: 5,
          arm: 'right',
          rightArmHasClaw: true,
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            actuators: { [ActuatorType.HAND]: true },
          },
        }),
      );

      expect(result.finalToHit).toBe(6);
      expect(result.modifiers).toContainEqual(
        expect.objectContaining({ name: 'Using Claws', value: 1 }),
      );
      expect(result.modifiers).not.toContainEqual(
        expect.objectContaining({ name: 'Hand actuator destroyed' }),
      );
    });

    it('should stack multiple actuator mods', () => {
      const result = calculatePunchToHit(
        makeInput({
          pilotingSkill: 5,
          componentDamage: {
            ...DEFAULT_COMPONENT_DAMAGE,
            actuators: {
              [ActuatorType.UPPER_ARM]: true,
              [ActuatorType.LOWER_ARM]: true,
              [ActuatorType.HAND]: true,
            },
          },
        }),
      );
      expect(result.finalToHit).toBe(10); // 5 + 2 + 2 + 1
    });
  });
});
