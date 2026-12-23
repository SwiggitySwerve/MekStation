/**
 * Vehicle Turret Lifecycle Helpers
 *
 * Clearing a jammed turret, and pure-state helpers for the optional `turretPivotedThisTurn` flag on
 * `IVehicleCombatState`. Live play does not use the latter. A pivot is a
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

import {
  GamePhase,
  GameStatus,
  type IGameEvent,
  type IGameSession,
  type IUnitGameState,
  type IVehicleCombatState,
} from '@/types/gameplay';

import { primaryTargetThisTurn } from './attackTargets';
import { createAttackLockedEvent } from './gameEvents/combat';
import {
  getActivePhaseUnitId,
  isActivationComplete,
} from './gameSessionActivation';
import { getUnitOperability } from './unitOperability';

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

/** A jammed turret and a crew that is not stunned (Tank.java:2395). */
export function canClearTurretJam(unit: IUnitGameState): boolean {
  if (unit.combatState?.kind !== 'vehicle') return false;
  const { turretLock, motive } = unit.combatState.state;
  return (
    (turretLock.primaryJammed === true ||
      turretLock.secondaryJammed === true) &&
    motive.crewStunnedPhases <= 0 &&
    getUnitOperability(unit).canAct
  );
}

/** Both turrets are cleared at once (TWGameManager.java:11261-11266). */
export function withTurretJamCleared(unit: IUnitGameState): IUnitGameState {
  if (unit.combatState?.kind !== 'vehicle') return unit;
  const { state } = unit.combatState;
  const { primaryJammed, secondaryJammed } = state.turretLock;
  return {
    ...unit,
    combatState: {
      kind: 'vehicle',
      state: {
        ...state,
        turretLock: {
          ...state.turretLock,
          ...(primaryJammed ? { primaryJammed: false } : {}),
          ...(secondaryJammed ? { secondaryJammed: false } : {}),
        },
      },
    },
  };
}

/** The activation that clears the jam: it ends the unit's fire for the turn. */
export function turretJamClearedEvent(
  gameId: string,
  sequence: number,
  turn: number,
  unitId: string,
): IGameEvent {
  const event = createAttackLockedEvent(gameId, sequence, turn, unitId);
  return { ...event, payload: { unitId, clearTurretJam: true } };
}

/** Whether the unit may give the order now; a unit that has fired may not. */
export function mayOrderTurretJamCleared(
  session: IGameSession,
  unitId: string | null | undefined,
): boolean {
  const { phase, status, units } = session.currentState;
  const unit = unitId ? units[unitId] : undefined;
  return (
    unit !== undefined &&
    phase === GamePhase.WeaponAttack &&
    status === GameStatus.Active &&
    canClearTurretJam(unit) &&
    !isActivationComplete(unit) &&
    getActivePhaseUnitId(session) === unit.id &&
    primaryTargetThisTurn(session, unit.id) === undefined
  );
}
