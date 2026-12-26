/**
 * Damage Pipeline Integration Tests
 *
 * Tests for Phase 3: Wire Damage Pipeline
 * Covers: armor absorption, structure penetration, transfer chain,
 * side torso cascade, head full damage, damageThisPhase tracking
 */

import {
  GamePhase,
  GameStatus,
  GameSide,
  GameEventType,
  LockState,
  Facing,
  MovementType,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import { resolveDamage, type IUnitDamageState } from '../damage';
import { createDamageAppliedEvent } from '../gameEvents';
import { applyEvent } from '../gameState';

function createTestDamageState(
  overrides: Partial<IUnitDamageState> = {},
): IUnitDamageState {
  return {
    armor: {
      head: 9,
      center_torso: 20,
      left_torso: 15,
      right_torso: 15,
      left_arm: 10,
      right_arm: 10,
      left_leg: 12,
      right_leg: 12,
      center_torso_rear: 0,
      left_torso_rear: 0,
      right_torso_rear: 0,
    },
    rearArmor: {
      center_torso: 10,
      left_torso: 7,
      right_torso: 7,
    },
    structure: {
      head: 3,
      center_torso: 16,
      left_torso: 12,
      right_torso: 12,
      left_arm: 8,
      right_arm: 8,
      left_leg: 12,
      right_leg: 12,
      center_torso_rear: 16,
      left_torso_rear: 12,
      right_torso_rear: 12,
    },
    destroyedLocations: [],
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    ...overrides,
  };
}

describe('Damage Pipeline - head damage', () => {
  it('should apply small head damage normally via resolveDamage', () => {
    const state = createTestDamageState();
    const result = resolveDamage(state, 'head', 3);

    expect(result.result.locationDamages[0].armorDamage).toBe(3);
    expect(result.result.locationDamages[0].armorRemaining).toBe(6);
  });

  it('should apply full high-damage hits to head armor and structure', () => {
    const state = createTestDamageState();
    const result = resolveDamage(state, 'head', 20);

    expect(result.result.locationDamages[0].damage).toBe(20);
    expect(result.result.locationDamages[0].armorDamage).toBe(9);
    expect(result.result.locationDamages[0].structureDamage).toBe(3);
    expect(result.result.locationDamages[0].armorRemaining).toBe(0);
    expect(result.result.locationDamages[0].structureRemaining).toBe(0);
    expect(result.result.locationDamages[0].destroyed).toBe(true);
  });

  it('should allow under-3 damage to head without modification', () => {
    const state = createTestDamageState();
    const result = resolveDamage(state, 'head', 2);

    expect(result.result.locationDamages[0].armorDamage).toBe(2);
    expect(result.result.locationDamages[0].armorRemaining).toBe(7);
  });
});

// =============================================================================
// DamageThisPhase Tracking Tests
// =============================================================================

describe('Damage Pipeline - damageThisPhase Tracking', () => {
  it('should accumulate damage in damageThisPhase via reducer', () => {
    const initialUnit: IUnitGameState = {
      id: 'unit-1',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      facing: Facing.North,
      heat: 0,
      movementThisTurn: MovementType.Stationary,
      hexesMovedThisTurn: 0,
      armor: {
        head: 9,
        center_torso: 20,
        left_torso: 15,
        right_torso: 15,
        left_arm: 10,
        right_arm: 10,
        left_leg: 12,
        right_leg: 12,
      },
      structure: {
        head: 3,
        center_torso: 16,
        left_torso: 12,
        right_torso: 12,
        left_arm: 8,
        right_arm: 8,
        left_leg: 12,
        right_leg: 12,
      },
      destroyedLocations: [],
      destroyedEquipment: [],
      ammo: {},
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
      lockState: LockState.Pending,
      damageThisPhase: 0,
    };

    let state: IGameState = {
      gameId: 'test',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      activationIndex: 0,
      units: { 'unit-1': initialUnit },
      turnEvents: [],
    };

    const event1 = createDamageAppliedEvent({
      gameId: 'test',
      sequence: 1,
      turn: 1,
      unitId: 'unit-1',
      location: 'center_torso',
      damage: 10,
      armorRemaining: 10,
      structureRemaining: 16,
      locationDestroyed: false,
    });
    state = applyEvent(state, event1);
    expect(state.units['unit-1'].damageThisPhase).toBe(10);

    const event2 = createDamageAppliedEvent({
      gameId: 'test',
      sequence: 2,
      turn: 1,
      unitId: 'unit-1',
      location: 'left_torso',
      damage: 12,
      armorRemaining: 3,
      structureRemaining: 12,
      locationDestroyed: false,
    });
    state = applyEvent(state, event2);
    expect(state.units['unit-1'].damageThisPhase).toBe(22);
  });

  it('should reset damageThisPhase on phase change', () => {
    const initialUnit: IUnitGameState = {
      id: 'unit-1',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      facing: Facing.North,
      heat: 0,
      movementThisTurn: MovementType.Stationary,
      hexesMovedThisTurn: 0,
      armor: { center_torso: 20 },
      structure: { center_torso: 16 },
      destroyedLocations: [],
      destroyedEquipment: [],
      ammo: {},
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
      lockState: LockState.Pending,
      damageThisPhase: 15,
    };

    const state: IGameState = {
      gameId: 'test',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      activationIndex: 0,
      units: { 'unit-1': initialUnit },
      turnEvents: [],
    };

    const phaseChangeEvent = {
      id: 'evt-phase',
      gameId: 'test',
      sequence: 1,
      timestamp: new Date().toISOString(),
      type: GameEventType.PhaseChanged as const,
      turn: 1,
      phase: GamePhase.Heat,
      payload: {
        fromPhase: GamePhase.WeaponAttack,
        toPhase: GamePhase.Heat,
      },
    };

    const newState = applyEvent(state, phaseChangeEvent);
    expect(newState.units['unit-1'].damageThisPhase).toBe(0);
  });
});
