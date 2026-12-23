/**
 * Vehicle Turret Lifecycle Helpers
 *
 * Pure-state helpers for the optional `turretPivotedThisTurn` flag on
 * `IVehicleCombatState`. Live play does not use them. A pivot is a
 * WeaponAttack-phase `FacingChanged` event with only `secondaryFacing`,
 * appended by `pivotVehicleTurret` (`gameSessionVehiclePivot.ts`).
 * `recordedFiringFacts` derives the current turn's pivot from that log, so
 * it survives reconstruction and lapses at the next turn without a clear
 * step. These helpers only build hand-made states for fixtures and pure
 * to-hit tests.
 *
 * @spec openspec/specs/firing-arc-calculation/spec.md
 *   Requirement: Vehicle Chin Turret Pivot Penalty
 */

import { IVehicleCombatState } from '@/types/gameplay';

/**
 * Set `turretPivotedThisTurn = true` on a vehicle combat state. Idempotent:
 * returns the same reference when the flag is already set. While set,
 * chin-turret weapons pick up the +1 from `calculateChinTurretPivotModifier`.
 * Live play records a pivot through `pivotVehicleTurret` instead.
 */
export function markTurretPivoted(
  state: IVehicleCombatState,
): IVehicleCombatState {
  if (state.turretPivotedThisTurn === true) return state;
  return { ...state, turretPivotedThisTurn: true };
}

/**
 * Clear `turretPivotedThisTurn` on a single vehicle combat state. Idempotent:
 * returns the same reference when the flag is already absent or false.
 */
export function clearTurretPivotedFlag(
  state: IVehicleCombatState,
): IVehicleCombatState {
  if (!state.turretPivotedThisTurn) return state;
  return { ...state, turretPivotedThisTurn: false };
}

/**
 * Clear `turretPivotedThisTurn` across a batch of vehicle combat states.
 * Returns the same input map reference when no state needs updating.
 *
 * @param states - Map keyed by `unitId` (matches the existing
 *   `IVehicleCombatState.unitId` convention).
 */
export function clearAllTurretPivotedFlags(
  states: Readonly<Record<string, IVehicleCombatState>>,
): Readonly<Record<string, IVehicleCombatState>> {
  let mutated = false;
  const next: Record<string, IVehicleCombatState> = {};
  for (const [unitId, state] of Object.entries(states)) {
    const cleared = clearTurretPivotedFlag(state);
    if (cleared !== state) mutated = true;
    next[unitId] = cleared;
  }
  return mutated ? next : states;
}
