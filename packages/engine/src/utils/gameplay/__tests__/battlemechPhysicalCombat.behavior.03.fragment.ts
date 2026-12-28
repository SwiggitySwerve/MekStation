import {
  Facing,
  GameSide,
  MovementType,
  UnitType,
  unitState,
  getEligiblePhysicalAttacks,
} from './battlemechPhysicalCombat.behavior.test-helpers';

describe('BattleMech physical combat behavior validation lane', () => {
  it('projects charge and DFA displacement conflicts as restricted options', () => {
    const attacker = unitState(
      'attacker',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Southeast,
      },
    );
    const target = unitState(
      'target',
      GameSide.Opponent,
      { q: 1, r: 0 },
      {
        isMakingDisplacementAttack: true,
      },
    );

    const options = getEligiblePhysicalAttacks(attacker, target, {
      attackerTonnage: 80,
      attackerPilotingSkill: 5,
      targetTonnage: 75,
      attackerRanThisTurn: true,
      attackerJumpedThisTurn: true,
      pushDestinationValid: true,
    });
    const byType = new Map(
      options.map((option) => [option.attackType, option]),
    );

    expect(options).toHaveLength(9);
    expect(byType.get('charge')?.restrictionsFailed).toContain(
      'TargetMakingDisplacementAttack',
    );
    expect(byType.get('dfa')?.restrictionsFailed).toContain(
      'TargetMakingDisplacementAttack',
    );
    expect(byType.get('kick')?.restrictionsFailed).not.toContain(
      'TargetMakingDisplacementAttack',
    );
    expect(byType.get('push')?.restrictionsFailed).toContain(
      'TargetMakingDisplacementAttack',
    );
  });

  it('projects push displacement conflicts with counter-push ownership', () => {
    const attacker = unitState(
      'attacker',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Southeast,
        targetedByDisplacementAttackerId: 'other-attacker',
      },
    );
    const target = unitState(
      'target',
      GameSide.Opponent,
      { q: 1, r: 0 },
      {
        isMakingDisplacementAttack: true,
        isPushing: true,
        displacementAttackTargetId: 'third-unit',
      },
    );

    const options = getEligiblePhysicalAttacks(attacker, target, {
      attackerTonnage: 80,
      attackerPilotingSkill: 5,
      targetTonnage: 75,
      attackerRanThisTurn: true,
      attackerJumpedThisTurn: true,
      pushDestinationValid: true,
    });
    const byType = new Map(
      options.map((option) => [option.attackType, option]),
    );

    expect(options).toHaveLength(9);
    expect(byType.get('push')?.restrictionsFailed).toContain(
      'TargetPushingAnotherMek',
    );
    expect(byType.get('charge')?.restrictionsFailed).toContain(
      'TargetMakingDisplacementAttack',
    );
    expect(byType.get('dfa')?.restrictionsFailed).toContain(
      'TargetMakingDisplacementAttack',
    );
  });

  it('projects reachable airborne VTOL targets as DFA candidates', () => {
    const attacker = unitState(
      'attacker',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Southeast,
        movementThisTurn: MovementType.Jump,
      },
    );
    const target = unitState(
      'target',
      GameSide.Opponent,
      { q: 1, r: 0 },
      {
        isAirborne: true,
        unitType: UnitType.VTOL,
      },
    );

    const options = getEligiblePhysicalAttacks(attacker, target, {
      attackerTonnage: 80,
      attackerPilotingSkill: 5,
      targetTonnage: 75,
      attackerJumpedThisTurn: true,
      attackerJumpMP: 3,
      elevationDifference: 4,
    });
    const dfa = options.find((option) => option.attackType === 'dfa');
    const kick = options.find((option) => option.attackType === 'kick');

    expect(dfa?.restrictionsFailed).toEqual([]);
    expect(kick?.restrictionsFailed).toContain('TargetAirborne');
  });

  it('projects mechanical jump booster DFA attempts as restricted', () => {
    const attacker = unitState(
      'attacker',
      GameSide.Player,
      { q: 0, r: 0 },
      {
        facing: Facing.Southeast,
        movementThisTurn: MovementType.Jump,
        usedMechanicalJumpBoosterThisTurn: true,
      },
    );
    const target = unitState('target', GameSide.Opponent, { q: 1, r: 0 });

    const options = getEligiblePhysicalAttacks(attacker, target, {
      attackerTonnage: 80,
      attackerPilotingSkill: 5,
      targetTonnage: 75,
    });
    const dfa = options.find((option) => option.attackType === 'dfa');

    expect(dfa?.restrictionsFailed).toContain('MechanicalJumpBooster');
  });
});
