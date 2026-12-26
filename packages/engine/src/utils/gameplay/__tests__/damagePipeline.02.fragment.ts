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
  LockState,
  Facing,
  MovementType,
  type IGameState,
  type IUnitGameState,
} from '@/types/gameplay';

import { createDamageAppliedEvent } from '../gameEvents';
import { applyEvent } from '../gameState';

describe('Damage Pipeline - Side Torso Cascade', () => {
  it('should cascade left torso destruction to left arm in reducer', () => {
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
        left_torso: 0,
        right_torso: 15,
        left_arm: 10,
        right_arm: 10,
        left_leg: 12,
        right_leg: 12,
      },
      structure: {
        head: 3,
        center_torso: 16,
        left_torso: 0,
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

    const damageEvent = createDamageAppliedEvent({
      gameId: 'test',
      sequence: 1,
      turn: 1,
      unitId: 'unit-1',
      location: 'left_torso',
      damage: 5,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    });

    const newState = applyEvent(state, damageEvent);
    const unit = newState.units['unit-1'];

    expect(unit.destroyedLocations).toContain('left_torso');
    expect(unit.destroyedLocations).toContain('left_arm');
    expect(unit.armor['left_arm']).toBe(0);
    expect(unit.structure['left_arm']).toBe(0);
  });

  it('should cascade right torso destruction to right arm in reducer', () => {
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
        right_torso: 0,
        left_arm: 10,
        right_arm: 10,
        left_leg: 12,
        right_leg: 12,
      },
      structure: {
        head: 3,
        center_torso: 16,
        left_torso: 12,
        right_torso: 0,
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

    const damageEvent = createDamageAppliedEvent({
      gameId: 'test',
      sequence: 1,
      turn: 1,
      unitId: 'unit-1',
      location: 'right_torso',
      damage: 5,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    });

    const newState = applyEvent(state, damageEvent);
    const unit = newState.units['unit-1'];

    expect(unit.destroyedLocations).toContain('right_torso');
    expect(unit.destroyedLocations).toContain('right_arm');
    expect(unit.armor['right_arm']).toBe(0);
    expect(unit.structure['right_arm']).toBe(0);
  });

  it('should not cascade if arm is already destroyed', () => {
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
        left_torso: 0,
        right_torso: 15,
        left_arm: 0,
        right_arm: 10,
        left_leg: 12,
        right_leg: 12,
      },
      structure: {
        head: 3,
        center_torso: 16,
        left_torso: 0,
        right_torso: 12,
        left_arm: 0,
        right_arm: 8,
        left_leg: 12,
        right_leg: 12,
      },
      destroyedLocations: ['left_arm'],
      destroyedEquipment: [],
      ammo: {},
      pilotWounds: 0,
      pilotConscious: true,
      destroyed: false,
      lockState: LockState.Pending,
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

    const damageEvent = createDamageAppliedEvent({
      gameId: 'test',
      sequence: 1,
      turn: 1,
      unitId: 'unit-1',
      location: 'left_torso',
      damage: 5,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    });

    const newState = applyEvent(state, damageEvent);
    const unit = newState.units['unit-1'];

    // Only 2 entries: the already-destroyed left_arm + newly destroyed left_torso
    expect(unit.destroyedLocations).toContain('left_torso');
    expect(unit.destroyedLocations).toContain('left_arm');
    expect(
      unit.destroyedLocations.filter((l) => l === 'left_arm'),
    ).toHaveLength(1);
  });
});
