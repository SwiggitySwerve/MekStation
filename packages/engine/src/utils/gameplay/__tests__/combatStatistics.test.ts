/**
 * Tests for Combat Statistics Projection Functions
 */

import { IGameEvent, GameEventType, GamePhase } from '@/types/gameplay';

import {
  DamageCreditBasis,
  projectDamageCredits,
  projectDamageMatrix,
  projectKillCredits,
  projectUnitPerformance,
  UNATTRIBUTED_DAMAGE_SOURCE,
} from '../combatStatistics';

// =============================================================================
// Test Helpers
// =============================================================================

function createDamageEvent(
  sequence: number,
  turn: number,
  unitId: string,
  damage: number,
  sourceUnitId?: string,
): IGameEvent {
  return {
    id: `event-${sequence}`,
    gameId: 'test-game',
    sequence,
    timestamp: new Date().toISOString(),
    type: GameEventType.DamageApplied,
    turn,
    phase: GamePhase.WeaponAttack,
    payload: {
      unitId,
      location: 'center_torso',
      damage,
      armorRemaining: 10,
      structureRemaining: 10,
      locationDestroyed: false,
      sourceUnitId,
    },
  };
}

function createKillEvent(
  sequence: number,
  turn: number,
  unitId: string,
  killerUnitId?: string,
): IGameEvent {
  return {
    id: `event-${sequence}`,
    gameId: 'test-game',
    sequence,
    timestamp: new Date().toISOString(),
    type: GameEventType.UnitDestroyed,
    turn,
    phase: GamePhase.WeaponAttack,
    payload: {
      unitId,
      cause: 'damage',
      killerUnitId,
    },
  };
}

// =============================================================================
// projectDamageMatrix Tests
// =============================================================================

describe('projectDamageMatrix', () => {
  it('returns empty matrix for empty events array', () => {
    const result = projectDamageMatrix([]);

    expect(result.matrix.size).toBe(0);
    expect(result.totalDealt.size).toBe(0);
    expect(result.totalReceived.size).toBe(0);
  });

  it('aggregates damage from multiple events correctly', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-b', 10, 'unit-a'),
      createDamageEvent(2, 1, 'unit-b', 5, 'unit-a'),
      createDamageEvent(3, 2, 'unit-a', 8, 'unit-b'),
    ];

    const result = projectDamageMatrix(events);

    // unit-a dealt 15 total to unit-b
    expect(result.matrix.get('unit-a')?.get('unit-b')).toBe(15);
    // unit-b dealt 8 total to unit-a
    expect(result.matrix.get('unit-b')?.get('unit-a')).toBe(8);

    // Total dealt
    expect(result.totalDealt.get('unit-a')).toBe(15);
    expect(result.totalDealt.get('unit-b')).toBe(8);

    // Total received
    expect(result.totalReceived.get('unit-a')).toBe(8);
    expect(result.totalReceived.get('unit-b')).toBe(15);
  });

  it('handles undefined sourceUnitId as "Self/Environment"', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-a', 10, undefined), // Self-damage
      createDamageEvent(2, 1, 'unit-a', 5, 'unit-b'),
    ];

    const result = projectDamageMatrix(events);

    // Self/Environment dealt 10 to unit-a
    expect(result.matrix.get('Self/Environment')?.get('unit-a')).toBe(10);
    // unit-b dealt 5 to unit-a
    expect(result.matrix.get('unit-b')?.get('unit-a')).toBe(5);

    // Total received by unit-a
    expect(result.totalReceived.get('unit-a')).toBe(15);
  });

  it('ignores non-DamageApplied events', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-b', 10, 'unit-a'),
      createKillEvent(2, 1, 'unit-b', 'unit-a'),
    ];

    const result = projectDamageMatrix(events);

    // Only damage event should be counted
    expect(result.matrix.get('unit-a')?.get('unit-b')).toBe(10);
    expect(result.totalDealt.get('unit-a')).toBe(10);
  });
});

// =============================================================================
// projectKillCredits Tests
// =============================================================================

describe('projectKillCredits', () => {
  it('returns empty array for empty events array', () => {
    const result = projectKillCredits([]);
    expect(result).toEqual([]);
  });

  it('extracts kill credits with correct turn numbers', () => {
    const events: IGameEvent[] = [
      createKillEvent(1, 1, 'unit-b', 'unit-a'),
      createKillEvent(2, 3, 'unit-c', 'unit-a'),
      createKillEvent(3, 5, 'unit-d', 'unit-b'),
    ];

    const result = projectKillCredits(events);

    expect(result).toHaveLength(3);
    expect(result[0]).toEqual({
      killerId: 'unit-a',
      victimId: 'unit-b',
      turn: 1,
      sequence: 1,
      cause: 'damage',
    });
    expect(result[1]).toEqual({
      killerId: 'unit-a',
      victimId: 'unit-c',
      turn: 3,
      sequence: 2,
      cause: 'damage',
    });
    expect(result[2]).toEqual({
      killerId: 'unit-b',
      victimId: 'unit-d',
      turn: 5,
      sequence: 3,
      cause: 'damage',
    });
  });

  it('handles undefined killerUnitId for self-destruction', () => {
    const events: IGameEvent[] = [
      createKillEvent(1, 2, 'unit-a', undefined), // Self-destruction
      createKillEvent(2, 3, 'unit-b', 'unit-c'),
    ];

    const result = projectKillCredits(events);

    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      killerId: undefined,
      victimId: 'unit-a',
      turn: 2,
      sequence: 1,
      cause: 'damage',
    });
    expect(result[1]).toEqual({
      killerId: 'unit-c',
      victimId: 'unit-b',
      turn: 3,
      sequence: 2,
      cause: 'damage',
    });
  });

  it('ignores non-UnitDestroyed events', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-b', 10, 'unit-a'),
      createKillEvent(2, 2, 'unit-b', 'unit-a'),
    ];

    const result = projectKillCredits(events);

    expect(result).toHaveLength(1);
    expect(result[0].victimId).toBe('unit-b');
  });
});

// =============================================================================
// projectUnitPerformance Tests
// =============================================================================

describe('projectUnitPerformance', () => {
  it('returns zero stats for empty events array', () => {
    const result = projectUnitPerformance([], 'unit-a');

    expect(result).toEqual({
      unitId: 'unit-a',
      damageDealt: 0,
      damageReceived: 0,
      kills: 0,
      survived: true,
    });
  });

  it('aggregates damage dealt by the unit', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-b', 10, 'unit-a'),
      createDamageEvent(2, 1, 'unit-c', 5, 'unit-a'),
      createDamageEvent(3, 2, 'unit-a', 8, 'unit-b'),
    ];

    const result = projectUnitPerformance(events, 'unit-a');

    expect(result.damageDealt).toBe(15); // 10 + 5
    expect(result.damageReceived).toBe(8);
  });

  it('aggregates damage received by the unit', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-a', 10, 'unit-b'),
      createDamageEvent(2, 1, 'unit-a', 5, 'unit-c'),
      createDamageEvent(3, 2, 'unit-b', 8, 'unit-a'),
    ];

    const result = projectUnitPerformance(events, 'unit-a');

    expect(result.damageReceived).toBe(15); // 10 + 5
    expect(result.damageDealt).toBe(8);
  });

  it('counts kills by the unit', () => {
    const events: IGameEvent[] = [
      createKillEvent(1, 1, 'unit-b', 'unit-a'),
      createKillEvent(2, 2, 'unit-c', 'unit-a'),
      createKillEvent(3, 3, 'unit-d', 'unit-b'),
    ];

    const result = projectUnitPerformance(events, 'unit-a');

    expect(result.kills).toBe(2); // unit-b and unit-c
  });

  it('sets survived to false if unit was destroyed', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-b', 10, 'unit-a'),
      createKillEvent(2, 2, 'unit-a', 'unit-b'),
    ];

    const result = projectUnitPerformance(events, 'unit-a');

    expect(result.survived).toBe(false);
  });

  it('sets survived to true if unit was not destroyed', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-b', 10, 'unit-a'),
      createKillEvent(2, 2, 'unit-b', 'unit-a'),
    ];

    const result = projectUnitPerformance(events, 'unit-a');

    expect(result.survived).toBe(true);
  });

  it('aggregates all stats correctly for a unit', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-b', 10, 'unit-a'),
      createDamageEvent(2, 1, 'unit-c', 5, 'unit-a'),
      createDamageEvent(3, 2, 'unit-a', 8, 'unit-b'),
      createDamageEvent(4, 2, 'unit-a', 3, 'unit-c'),
      createKillEvent(5, 3, 'unit-b', 'unit-a'),
      createKillEvent(6, 4, 'unit-c', 'unit-a'),
    ];

    const result = projectUnitPerformance(events, 'unit-a');

    expect(result).toEqual({
      unitId: 'unit-a',
      damageDealt: 15, // 10 + 5
      damageReceived: 11, // 8 + 3
      kills: 2, // unit-b and unit-c
      survived: true,
    });
  });

  it('handles self-damage correctly (not counted as dealt)', () => {
    const events: IGameEvent[] = [
      createDamageEvent(1, 1, 'unit-a', 10, undefined), // Self-damage
      createDamageEvent(2, 1, 'unit-b', 5, 'unit-a'),
    ];

    const result = projectUnitPerformance(events, 'unit-a');

    expect(result.damageDealt).toBe(5); // Only damage to unit-b
    expect(result.damageReceived).toBe(10); // Self-damage received
  });
});

// =============================================================================
// Damage credit for legacy sourceless DamageApplied events
// @spec openspec/specs/combat-analytics/spec.md (Damage Matrix Projection)
// =============================================================================

function createAttackResolvedEvent(
  sequence: number,
  turn: number,
  attackerId: string,
  targetId: string,
  hit: boolean,
  phase: GamePhase = GamePhase.WeaponAttack,
): IGameEvent {
  return {
    id: `event-${sequence}`,
    gameId: 'test-game',
    sequence,
    timestamp: new Date().toISOString(),
    type: GameEventType.AttackResolved,
    turn,
    phase,
    payload: {
      attackerId,
      targetId,
      weaponId: 'medium-laser',
      roll: hit ? 9 : 3,
      toHitNumber: 7,
      hit,
      ...(hit ? { location: 'center_torso', damage: 5 } : {}),
    },
  };
}

function createUnitEvent(
  sequence: number,
  turn: number,
  type: GameEventType,
  unitId: string,
  phase: GamePhase = GamePhase.WeaponAttack,
): IGameEvent {
  return {
    id: `event-${sequence}`,
    gameId: 'test-game',
    sequence,
    timestamp: new Date().toISOString(),
    type,
    turn,
    phase,
    payload: { unitId, location: 'center_torso' },
  };
}

function sourcelessDamage(
  sequence: number,
  turn: number,
  unitId: string,
  damage: number,
  phase: GamePhase = GamePhase.WeaponAttack,
): IGameEvent {
  return { ...createDamageEvent(sequence, turn, unitId, damage), phase };
}

describe('damage credit for sourceless DamageApplied', () => {
  it('credits a hit chain (damage, location destroyed, transfer) to the recorded attacker', () => {
    const events: IGameEvent[] = [
      createAttackResolvedEvent(1, 1, 'unit-a', 'unit-b', true),
      sourcelessDamage(2, 1, 'unit-b', 5),
      createUnitEvent(3, 1, GameEventType.LocationDestroyed, 'unit-b'),
      createUnitEvent(4, 1, GameEventType.TransferDamage, 'unit-b'),
      sourcelessDamage(5, 1, 'unit-b', 2),
    ];

    expect(projectDamageCredits(events)).toEqual([
      {
        targetId: 'unit-b',
        damage: 5,
        sourceUnitId: 'unit-a',
        basis: DamageCreditBasis.InferredFromAttack,
      },
      {
        targetId: 'unit-b',
        damage: 2,
        sourceUnitId: 'unit-a',
        basis: DamageCreditBasis.InferredFromAttack,
      },
    ]);

    const matrix = projectDamageMatrix(events);
    expect(matrix.matrix.get('unit-a')?.get('unit-b')).toBe(7);
    expect(matrix.matrix.has(UNATTRIBUTED_DAMAGE_SOURCE)).toBe(false);
    expect(matrix.totalDealt.get('unit-a')).toBe(7);
    expect(matrix.totalReceived.get('unit-b')).toBe(7);
    expect(matrix.inferredDealt.get('unit-a')).toBe(7);
    expect(matrix.inferredTotal).toBe(7);
    expect(matrix.unattributedTotal).toBe(0);

    expect(projectUnitPerformance(events, 'unit-a')).toEqual({
      unitId: 'unit-a',
      damageDealt: 7,
      damageReceived: 0,
      kills: 0,
      survived: true,
    });
    expect(projectUnitPerformance(events, 'unit-b').damageReceived).toBe(7);
  });

  it('reproduces the reported battle shape: every sourceless hit is credited', () => {
    const events: IGameEvent[] = [];
    let seq = 0;
    for (let i = 0; i < 10; i++) {
      const attacker = i % 2 === 0 ? 'player-1' : 'opfor-1';
      const target = i % 2 === 0 ? 'opfor-1' : 'player-1';
      events.push(
        createAttackResolvedEvent(++seq, 1 + i, attacker, target, true),
      );
      events.push(sourcelessDamage(++seq, 1 + i, target, i < 2 ? 6 : 5));
    }

    const matrix = projectDamageMatrix(events);
    expect(matrix.matrix.has(UNATTRIBUTED_DAMAGE_SOURCE)).toBe(false);
    expect(matrix.totalDealt.get('player-1')).toBe(26);
    expect(matrix.totalDealt.get('opfor-1')).toBe(26);
    expect(matrix.inferredTotal).toBe(52);
    expect(projectUnitPerformance(events, 'player-1').damageDealt).toBe(26);
    expect(projectUnitPerformance(events, 'opfor-1').damageDealt).toBe(26);
  });

  it('explicit sourceUnitId wins over a preceding hit, including friendly fire', () => {
    const events: IGameEvent[] = [
      createAttackResolvedEvent(1, 1, 'enemy-1', 'unit-b', true),
      createDamageEvent(2, 1, 'unit-b', 4, 'friend-1'),
      sourcelessDamage(3, 1, 'unit-b', 3),
    ];

    const credits = projectDamageCredits(events);
    expect(credits[0]).toEqual({
      targetId: 'unit-b',
      damage: 4,
      sourceUnitId: 'friend-1',
      basis: DamageCreditBasis.Explicit,
    });
    expect(credits[1].sourceUnitId).toBe('enemy-1');

    const matrix = projectDamageMatrix(events);
    expect(matrix.matrix.get('friend-1')?.get('unit-b')).toBe(4);
    expect(matrix.matrix.get('enemy-1')?.get('unit-b')).toBe(3);
    expect(projectUnitPerformance(events, 'friend-1').damageDealt).toBe(4);
    expect(projectUnitPerformance(events, 'enemy-1').damageDealt).toBe(3);
  });

  it('keeps an explicit redirected source even when it differs from the recorded attacker', () => {
    const events: IGameEvent[] = [
      createAttackResolvedEvent(1, 1, 'unit-a', 'unit-b', true),
      createDamageEvent(2, 1, 'unit-c', 5, 'unit-a'),
    ];

    expect(projectDamageCredits(events)).toEqual([
      {
        targetId: 'unit-c',
        damage: 5,
        sourceUnitId: 'unit-a',
        basis: DamageCreditBasis.Explicit,
      },
    ]);
  });

  it.each<[string, IGameEvent[]]>([
    [
      'a miss',
      [
        createAttackResolvedEvent(1, 1, 'unit-a', 'unit-b', false),
        sourcelessDamage(2, 1, 'unit-b', 5),
      ],
    ],
    [
      'a hit against a different target',
      [
        createAttackResolvedEvent(1, 1, 'unit-a', 'unit-c', true),
        sourcelessDamage(2, 1, 'unit-b', 5),
      ],
    ],
    [
      'a stale hit from an earlier turn',
      [
        createAttackResolvedEvent(1, 1, 'unit-a', 'unit-b', true),
        sourcelessDamage(2, 2, 'unit-b', 5),
      ],
    ],
    [
      'heat-phase damage after a weapon hit',
      [
        createAttackResolvedEvent(1, 1, 'unit-a', 'unit-b', true),
        sourcelessDamage(2, 1, 'unit-b', 5, GamePhase.Heat),
      ],
    ],
    [
      'an ammo explosion after the hit critical',
      [
        createAttackResolvedEvent(1, 1, 'unit-a', 'unit-b', true),
        createDamageEvent(2, 1, 'unit-b', 5, 'unit-a'),
        createUnitEvent(3, 1, GameEventType.CriticalHitResolved, 'unit-b'),
        createUnitEvent(4, 1, GameEventType.AmmoExplosion, 'unit-b'),
        sourcelessDamage(5, 1, 'unit-b', 20),
      ],
    ],
    [
      'a fall after the hit forced a piloting roll',
      [
        createAttackResolvedEvent(1, 1, 'unit-a', 'unit-b', true),
        createDamageEvent(2, 1, 'unit-b', 5, 'unit-a'),
        createUnitEvent(3, 1, GameEventType.PSRTriggered, 'unit-b'),
        createUnitEvent(4, 1, GameEventType.UnitFell, 'unit-b'),
        sourcelessDamage(5, 1, 'unit-b', 20),
      ],
    ],
    [
      'damage to the target after another unit was damaged',
      [
        createAttackResolvedEvent(1, 1, 'unit-a', 'unit-b', true),
        sourcelessDamage(2, 1, 'unit-c', 3),
        sourcelessDamage(3, 1, 'unit-b', 5),
      ],
    ],
  ])('leaves sourceless damage unattributed after %s', (_label, events) => {
    const last = projectDamageCredits(events).at(-1);
    expect(last?.basis).toBe(DamageCreditBasis.Unattributed);
    expect(last?.sourceUnitId).toBeUndefined();

    const matrix = projectDamageMatrix(events);
    expect(matrix.unattributedTotal).toBe(
      projectDamageCredits(events)
        .filter((c) => c.basis === DamageCreditBasis.Unattributed)
        .reduce((sum, c) => sum + c.damage, 0),
    );
    expect(matrix.matrix.get(UNATTRIBUTED_DAMAGE_SOURCE)?.get('unit-b')).toBe(
      last?.damage,
    );
    expect(matrix.inferredTotal).toBe(0);
    expect(projectUnitPerformance(events, 'unit-a').damageDealt).toBe(
      events.some(
        (e) =>
          e.type === GameEventType.DamageApplied &&
          (e.payload as { sourceUnitId?: string }).sourceUnitId === 'unit-a',
      )
        ? 5
        : 0,
    );
  });
});
