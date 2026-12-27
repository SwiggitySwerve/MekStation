/**
 * Tests for the vehicle turret-pivot helper.
 *
 * Locks in the SET semantics for `turretPivotedThisTurn` on
 * `IVehicleCombatState`. The flag drives the +1 chin-turret pivot to-hit
 * penalty (see `calculateChinTurretPivotModifier`).
 */

import { describe, expect, it } from '@jest/globals';

import type { IVehicleCombatState } from '@/types/gameplay';

import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';

import { createVehicleCombatState } from '../vehicleDamage';
import { markTurretPivoted } from '../vehicleTurretLifecycle';

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------

function makeVehicleState(
  overrides: Partial<IVehicleCombatState> = {},
): IVehicleCombatState {
  return {
    ...createVehicleCombatState({
      unitId: 'tank-1',
      motionType: GroundMotionType.TRACKED,
      originalCruiseMP: 4,
      armor: {},
      structure: {},
    }),
    ...overrides,
  };
}

describe('markTurretPivoted', () => {
  it('sets turretPivotedThisTurn = true on a state without the flag', () => {
    const state = makeVehicleState();
    expect(state.turretPivotedThisTurn).toBeUndefined();

    const result = markTurretPivoted(state);

    expect(result.turretPivotedThisTurn).toBe(true);
    // New object identity (immutable update).
    expect(result).not.toBe(state);
  });

  it('is idempotent — returns the same reference when already pivoted', () => {
    const state = makeVehicleState({ turretPivotedThisTurn: true });

    const result = markTurretPivoted(state);

    expect(result).toBe(state); // Same reference, no-op.
    expect(result.turretPivotedThisTurn).toBe(true);
  });
});
