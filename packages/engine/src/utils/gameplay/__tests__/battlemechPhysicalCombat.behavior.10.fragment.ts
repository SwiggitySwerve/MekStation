import {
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
  it('resolves stale physical declarations against ejected targets as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack('kick', physicalContext());
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'target', { hasEjected: true }),
      new Map([['attacker', physicalContext()]]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(resolved, 'kick', 'TargetEjected');
  });

  it('rejects swarming physical targets before scheduling resolution', () => {
    const rejected = declarePhysicalAttack(
      withPhysicalPositions(physicalPhaseSession(), {}, { isSwarming: true }),
      'attacker',
      'target',
      'kick',
      physicalContext(),
    );

    expectDeclarationRefused(rejected, 'kick', 'TargetSwarming');
  });

  it('resolves stale physical declarations against swarming targets as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack('kick', physicalContext());
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'target', { isSwarming: true }),
      new Map([['attacker', physicalContext()]]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(resolved, 'kick', 'TargetSwarming');
  });

  it('rejects targets making DFA before scheduling physical resolution', () => {
    const rejected = declarePhysicalAttack(
      withPhysicalPositions(physicalPhaseSession(), {}, { isMakingDFA: true }),
      'attacker',
      'target',
      'kick',
      physicalContext(),
    );

    expectDeclarationRefused(rejected, 'kick', 'TargetMakingDFA');
  });

  it('rejects charge targets making displacement attacks before scheduling physical resolution', () => {
    const rejected = declarePhysicalAttack(
      withPhysicalPositions(
        physicalPhaseSession(),
        {},
        { isMakingDisplacementAttack: true },
      ),
      'attacker',
      'target',
      'charge',
      physicalContext({ attackerRanThisTurn: true }),
    );

    expectDeclarationRefused(
      rejected,
      'charge',
      'TargetMakingDisplacementAttack',
    );
  });

  it('resolves stale DFA declarations against targets owned by another displacement attacker as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack(
      'dfa',
      physicalContext({ attackerJumpedThisTurn: true }),
    );
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'target', {
        targetedByDisplacementAttackerId: 'other-attacker',
      }),
      new Map([
        ['attacker', physicalContext({ attackerJumpedThisTurn: true })],
      ]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(
      resolved,
      'dfa',
      'TargetOfDisplacementAttack',
    );
  });

  it('resolves stale DFA declarations against DropShip targets as invalid events', () => {
    const declared = declareAdjacentPhysicalAttack(
      'dfa',
      physicalContext({ attackerJumpedThisTurn: true }),
    );
    const resolved = resolveAllPhysicalAttacks(
      withUnitState(declared, 'target', { unitType: UnitType.DROPSHIP }),
      new Map([
        ['attacker', physicalContext({ attackerJumpedThisTurn: true })],
      ]),
      scriptedDice([6, 6, 3]),
    );

    expectStaleDeclarationRefused(resolved, 'dfa', 'TargetDropShip');
  });

  it('rejects push targets making non-push displacement attacks before scheduling physical resolution', () => {
    const rejected = declarePhysicalAttack(
      withPhysicalPositions(
        physicalPhaseSession(),
        {},
        { isMakingDisplacementAttack: true },
      ),
      'attacker',
      'target',
      'push',
      physicalContext(),
    );

    expectDeclarationRefused(
      rejected,
      'push',
      'TargetMakingDisplacementAttack',
    );
  });
});
