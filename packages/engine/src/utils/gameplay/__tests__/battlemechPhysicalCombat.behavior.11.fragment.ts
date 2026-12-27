import {
  MovementType,
  UnitType,
  physicalPhaseSession,
  scriptedDice,
  physicalContext,
  withUnitState,
  withPhysicalPositions,
  declareAdjacentPhysicalAttack,
  declarePhysicalAttack,
  resolveAllPhysicalAttacks,
  expectDeclarationRefused,
  expectStaleDeclarationRefused,
} from './battlemechPhysicalCombat.behavior.test-helpers';

describe('BattleMech physical combat behavior validation lane', () => {
  it('resolves stale push declarations by attackers targeted by another displacement attacker as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack(
      'push',
      physicalContext(),
      {},
      {},
    );
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'attacker', {
        targetedByDisplacementAttackerId: 'other-attacker',
      }),
      new Map([['attacker', physicalContext()]]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(
      resolved,
      'push',
      'AttackerTargetOfDisplacementAttack',
    );
  });

  it('resolves stale physical declarations against targets making DFA as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack('kick', physicalContext());
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'target', { isMakingDFA: true }),
      new Map([['attacker', physicalContext()]]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(resolved, 'kick', 'TargetMakingDFA');
  });

  it('rejects physical targets inside another building before scheduling resolution', () => {
    const rejected = declarePhysicalAttack(
      withPhysicalPositions(
        physicalPhaseSession(),
        {},
        { occupiedBuildingId: 'building-east' },
      ),
      'attacker',
      'target',
      'kick',
      physicalContext(),
    );

    expectDeclarationRefused(rejected, 'kick', 'TargetInsideBuilding');
  });

  it('resolves stale physical declarations against targets inside another building as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack('kick', physicalContext());
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'target', {
        occupiedBuildingId: 'building-east',
      }),
      new Map([['attacker', physicalContext()]]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(resolved, 'kick', 'TargetInsideBuilding');
  });

  it('rejects airborne physical targets before scheduling resolution', () => {
    const rejected = declarePhysicalAttack(
      withPhysicalPositions(physicalPhaseSession(), {}, { isAirborne: true }),
      'attacker',
      'target',
      'kick',
      physicalContext(),
    );

    expectDeclarationRefused(rejected, 'kick', 'TargetAirborne');
  });

  it('resolves stale physical declarations against airborne targets as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack('kick', physicalContext());
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'target', { isAirborne: true }),
      new Map([['attacker', physicalContext()]]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(resolved, 'kick', 'TargetAirborne');
  });

  it('rejects unreachable airborne VTOL DFA declarations before scheduling resolution', () => {
    const context = physicalContext({
      attackerJumpedThisTurn: true,
      attackerJumpMP: 3,
      elevationDifference: 5,
    });
    const rejected = declarePhysicalAttack(
      withPhysicalPositions(
        physicalPhaseSession(),
        {
          movementThisTurn: MovementType.Jump,
          hexesMovedThisTurn: 4,
        },
        {
          isAirborne: true,
          unitType: UnitType.VTOL,
        },
      ),
      'attacker',
      'target',
      'dfa',
      context,
    );

    expectDeclarationRefused(rejected, 'dfa', 'ElevationMismatch');
  });

  it('resolves stale DFA declarations against unreachable airborne VTOL targets as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack(
      'dfa',
      physicalContext({
        attackerJumpedThisTurn: true,
        attackerJumpMP: 3,
        elevationDifference: 3,
      }),
      {
        movementThisTurn: MovementType.Jump,
        hexesMovedThisTurn: 4,
      },
    );
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'target', {
        isAirborne: true,
        unitType: UnitType.VTOL,
      }),
      new Map([
        [
          'attacker',
          physicalContext({
            attackerJumpedThisTurn: true,
            attackerJumpMP: 3,
            elevationDifference: 5,
          }),
        ],
      ]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(resolved, 'dfa', 'ElevationMismatch');
  });
});
