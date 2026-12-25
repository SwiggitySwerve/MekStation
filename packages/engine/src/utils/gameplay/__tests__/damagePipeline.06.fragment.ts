/**
 * Damage Pipeline Integration Tests
 *
 * Tests for Phase 3: Wire Damage Pipeline
 * Covers: armor absorption, structure penetration, transfer chain,
 * side torso cascade, head full damage, damageThisPhase tracking
 */

import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import {
  GameSide,
  GameEventType,
  RangeBracket,
  type IGameConfig,
  type IGameUnit,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
} from '@/types/gameplay';

import {
  createGameSession,
  startGame,
  declareAttack,
  resolveAttack,
  type DiceRoller,
} from '../gameSession';
import { rollInitiative, advancePhase } from '../gameSession';

// =============================================================================
// Helpers
// =============================================================================

function createTestConfig(): IGameConfig {
  return {
    mapRadius: 10,
    turnLimit: 0,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

function createTestUnit(overrides: Partial<IGameUnit> = {}): IGameUnit {
  return {
    id: 'unit-1',
    name: 'Test Mech',
    side: GameSide.Player,
    unitRef: 'test',
    pilotRef: 'pilot-1',
    gunnery: 4,
    piloting: 5,
    heatSinks: 10,
    // Seed ammo bins so ammo-consuming weapon tests (AC/20, etc.) can
    // fire. Per wire-ammo-consumption, firing with no matching non-empty
    // bin emits AttackInvalid instead of AttackResolved.
    ammoConstruction: [
      {
        binId: 'bin-ac20-1',
        weaponType: 'AC/20',
        location: 'rt',
        maxRounds: 40,
        damagePerRound: 20,
        isExplosive: true,
      },
    ],
    ...overrides,
  };
}

describe('Damage Pipeline - Full Integration', () => {
  it('halves resolveAttack damage on Low Profile glancing blows', () => {
    const units = [
      createTestUnit({
        id: 'attacker',
        name: 'Attacker',
        side: GameSide.Player,
      }),
      createTestUnit({
        id: 'target',
        name: 'Target',
        side: GameSide.Opponent,
        unitQuirks: ['low_profile'],
      }),
    ];
    const config = createTestConfig();
    let session = createGameSession(config, units);
    session = startGame(session, GameSide.Player);

    session = rollInitiative(session);
    session = advancePhase(session);
    session = advancePhase(session);

    session = declareAttack(
      session,
      'attacker',
      'target',
      [
        {
          weaponId: 'wpn-1',
          weaponName: 'Medium Laser',
          damage: 5,
          heat: 3,
          category: WeaponCategory.ENERGY,
          minRange: 0,
          shortRange: 3,
          mediumRange: 6,
          longRange: 9,
          isCluster: false,
        },
      ],
      3,
      RangeBracket.Short,
    );

    const attackEvent = session.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    )!;
    const toHitNumber = (attackEvent.payload as IAttackDeclaredPayload)
      .toHitNumber;

    let rollCount = 0;
    const deterministicRoller: DiceRoller = () => {
      rollCount++;
      if (rollCount === 1) {
        return {
          dice: [3, toHitNumber - 2],
          total: toHitNumber + 1,
          isSnakeEyes: false,
          isBoxcars: false,
        };
      }
      return { dice: [3, 4], total: 7, isSnakeEyes: false, isBoxcars: false };
    };

    session = resolveAttack(session, attackEvent, deterministicRoller);

    const resolved = session.events.find(
      (e) => e.type === GameEventType.AttackResolved,
    )?.payload as IAttackResolvedPayload;
    const damage = session.events.find(
      (e) => e.type === GameEventType.DamageApplied,
    )?.payload as IDamageAppliedPayload;

    expect(resolved).toMatchObject({
      hit: true,
      roll: toHitNumber + 1,
      toHitNumber,
      damage: 2,
      location: 'center_torso',
    });
    expect(damage).toMatchObject({
      unitId: 'target',
      location: 'center_torso',
      damage: 2,
    });
  });
});
