import {
  makeInput,
  canCharge,
  canDFA,
  canPush,
} from './physicalAttacks.test-helpers';

describe('physicalAttacks', () => {
  describe('source-backed physical legality gates', () => {
    it('gates charge and DFA on target class, posture, level and movement', () => {
      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerRanThisTurn: true,
            attackerUnitType: 'BattleMech',
            targetUnitType: 'Battle Armor',
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetNotMek',
      });
      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerRanThisTurn: true,
            attackerUnitType: 'Vehicle',
            targetUnitType: 'ProtoMech',
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetInfantryOrProtoMek',
      });
      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerRanThisTurn: true,
            targetProne: true,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetProne',
      });
      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerRanThisTurn: true,
            elevationDifference: 2,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'ElevationMismatch',
      });
      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerRanThisTurn: true,
            elevationDifference: 1,
          }),
        ),
      ).toMatchObject({
        allowed: true,
      });
      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerRanThisTurn: true,
            targetMovementComplete: false,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetMovementIncomplete',
      });
      expect(
        canCharge(
          makeInput({
            attackType: 'charge',
            attackerRanThisTurn: true,
            targetMovementComplete: false,
            targetImmobile: true,
          }),
        ),
      ).toMatchObject({
        allowed: true,
      });
      expect(
        canDFA(
          makeInput({
            attackType: 'dfa',
            attackerJumpedThisTurn: true,
            targetMovementComplete: false,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'TargetMovementIncomplete',
      });
      expect(
        canDFA(
          makeInput({
            attackType: 'dfa',
            attackerJumpedThisTurn: true,
            targetMovementComplete: false,
            targetImmobile: true,
          }),
        ),
      ).toMatchObject({
        allowed: true,
      });
    });

    it.each([
      [{ attackerUnitType: 'Vehicle' }, 'AttackerNotMek'],
      [{ attackerIsQuad: true }, 'AttackerQuad'],
      [{ attackerIsAirborne: true }, 'AttackerAirborne'],
      [{ attackerArmsFlipped: true }, 'ArmsFlipped'],
      [{ targetUnitType: 'ProtoMech' }, 'TargetNotMek'],
      [{ unitQuirks: ['no_arms'] }, 'NoArmsQuirk'],
      [{ attackerDestroyedLocations: ['left_arm'] }, 'LimbMissing'],
      [{ elevationDifference: 1 }, 'ElevationMismatch'],
      [{ attackerProne: true }, 'AttackerProne'],
      [{ targetProne: true }, 'TargetProne'],
      [
        { weaponsFiredFromArm: ['right-arm-medium-laser'] },
        'WeaponFiredThisTurn',
      ],
      [{ pushTargetDirectlyAhead: false }, 'TargetNotDirectlyAhead'],
    ])('disallows a push with %j', (extra, reasonCode) => {
      expect(
        canPush(makeInput({ attackType: 'push', ...extra })),
      ).toMatchObject({ allowed: false, reasonCode });
    });

    it('disallows DFA by a prone attacker even when the unit jumped', () => {
      expect(
        canDFA(
          makeInput({
            attackType: 'dfa',
            attackerJumpedThisTurn: true,
            attackerProne: true,
          }),
        ),
      ).toMatchObject({
        allowed: false,
        reasonCode: 'AttackerProne',
      });
    });
  });
});
