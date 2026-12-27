import {
  GameEventType,
  type IDamageAppliedPayload,
  type IHeatPayload,
  type IPilotHitPayload,
} from '@/types/gameplay';
/**
 * Game State Tests
 *
 * Tests for event-sourced game state derivation.
 */

import { applyEvent } from '../gameState';
import { createTestEvent, createOneUnitState } from './gameState.test-helpers';

describe('applyEvent - DamageApplied', () => {
  it('should update armor and structure', () => {
    const state = createOneUnitState();

    const damageEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.DamageApplied,
      payload: {
        unitId: 'unit-1',
        location: 'center_torso',
        damage: 10,
        armorRemaining: 15,
        structureRemaining: 16,
        locationDestroyed: false,
      } as IDamageAppliedPayload,
    });

    const newState = applyEvent(state, damageEvent);
    const unit = newState.units['unit-1'];

    expect(unit.armor['center_torso']).toBe(15);
    expect(unit.structure['center_torso']).toBe(16);
  });

  it('should track destroyed locations', () => {
    const state = createOneUnitState();

    const damageEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.DamageApplied,
      payload: {
        unitId: 'unit-1',
        location: 'left_arm',
        damage: 20,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      } as IDamageAppliedPayload,
    });

    const newState = applyEvent(state, damageEvent);

    expect(newState.units['unit-1'].destroyedLocations).toContain('left_arm');
  });

  it('should track critical hits', () => {
    const state = createOneUnitState();

    const damageEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.DamageApplied,
      payload: {
        unitId: 'unit-1',
        location: 'center_torso',
        damage: 5,
        armorRemaining: 0,
        structureRemaining: 10,
        locationDestroyed: false,
        criticals: ['engine', 'gyro'],
      } as IDamageAppliedPayload,
    });

    const newState = applyEvent(state, damageEvent);

    expect(newState.units['unit-1'].destroyedEquipment).toContain('engine');
    expect(newState.units['unit-1'].destroyedEquipment).toContain('gyro');
  });
});

// =============================================================================
// applyEvent Tests - HeatGenerated/HeatDissipated
// =============================================================================

describe('applyEvent - Heat events', () => {
  it('should update heat on HeatGenerated', () => {
    const state = createOneUnitState();

    const heatEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.HeatGenerated,
      payload: {
        unitId: 'unit-1',
        amount: 5,
        source: 'weapons',
        newTotal: 8,
      } as IHeatPayload,
    });

    const newState = applyEvent(state, heatEvent);

    expect(newState.units['unit-1'].heat).toBe(8);
  });

  it('should update heat on HeatDissipated', () => {
    let state = createOneUnitState();

    // Set initial heat
    state = {
      ...state,
      units: {
        ...state.units,
        'unit-1': { ...state.units['unit-1'], heat: 15 },
      },
    };

    const heatEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.HeatDissipated,
      payload: {
        unitId: 'unit-1',
        amount: -10,
        source: 'dissipation',
        newTotal: 5,
      } as IHeatPayload,
    });

    const newState = applyEvent(state, heatEvent);

    expect(newState.units['unit-1'].heat).toBe(5);
  });
});

// =============================================================================
// applyEvent Tests - PilotHit
// =============================================================================

describe('applyEvent - PilotHit', () => {
  it('should update pilot wounds', () => {
    const state = createOneUnitState();

    const pilotHitEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.PilotHit,
      payload: {
        unitId: 'unit-1',
        wounds: 1,
        totalWounds: 2,
        source: 'head_hit',
        consciousnessCheckRequired: false,
      } as IPilotHitPayload,
    });

    const newState = applyEvent(state, pilotHitEvent);

    expect(newState.units['unit-1'].pilotWounds).toBe(2);
    expect(newState.units['unit-1'].pilotConscious).toBe(true);
  });

  it('should handle consciousness check failure', () => {
    const state = createOneUnitState();

    const pilotHitEvent = createTestEvent({
      sequence: 2,
      type: GameEventType.PilotHit,
      payload: {
        unitId: 'unit-1',
        wounds: 2,
        totalWounds: 4,
        source: 'ammo_explosion',
        consciousnessCheckRequired: true,
        consciousnessCheckPassed: false,
      } as IPilotHitPayload,
    });

    const newState = applyEvent(state, pilotHitEvent);

    expect(newState.units['unit-1'].pilotConscious).toBe(false);
  });
});
