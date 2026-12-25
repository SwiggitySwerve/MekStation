/**
 * Vehicle Turret Lifecycle Helpers
 *
 * Clearing a jammed turret, and pure-state helpers for the optional `turretPivotedThisTurn` flag on
 * `IVehicleCombatState`. Only the shot preview marks a drafted pivot. A pivot is a
 * WeaponAttack-phase `FacingChanged` event with only `secondaryFacing`,
 * appended by `pivotVehicleTurret` (`gameSessionVehiclePivot.ts`).
 * `recordedFiringFacts` derives the current turn's pivot from that log, so
 * it survives reconstruction and lapses at the next turn without a clear
 * step. These helpers only build hand-made states for fixtures and pure
 * to-hit tests.
 */

import {
  GameEventType,
  GamePhase,
  GameStatus,
  type Facing,
  type IFacingChangedPayload,
  type IGameEvent,
  type IGameSession,
  type IUnitGameState,
  type IVehicleCombatState,
} from '@/types/gameplay';

import { primaryTargetThisTurn } from './attackTargets';
import { choosesGhostTarget } from './electronicWarfare/ghostTargets';
import { createAttackLockedEvent } from './gameEvents/combat';
import {
  getActivePhaseUnitId,
  isActivationComplete,
} from './gameSessionActivation';
import { getUnitOperability } from './unitOperability';
import {
  frontTurretFacingOf,
  hasAvailableTurret,
  hasTwoTurrets,
  isPrimaryTurretLocked,
  isSecondaryTurretLocked,
} from './vehicleFiringArc';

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
  return mayGiveUpFire(session, unitId, canClearTurretJam);
}

/** Whether the unit whose activation it is may spend its fire on `can`. */
export function mayGiveUpFire(
  session: IGameSession,
  unitId: string | null | undefined,
  can: (unit: IUnitGameState) => boolean,
): boolean {
  const { phase, status, units } = session.currentState;
  const unit = unitId ? units[unitId] : undefined;
  return (
    unit !== undefined &&
    phase === GamePhase.WeaponAttack &&
    status === GameStatus.Active &&
    can(unit) &&
    !isActivationComplete(unit) &&
    getActivePhaseUnitId(session) === unit.id &&
    !choosesGhostTarget(session, unit.id) &&
    primaryTargetThisTurn(session, unit.id) === undefined
  );
}

/** `front` is the second turret of a dual-turret vehicle. */
export type VehicleTurret = 'main' | 'front';

/**
 * Whether the turret can still be turned this turn: it is there, not locked or
 * jammed, and has not turned yet (Tank.java:504-512,550-553). The front turret
 * stays where it was left, so only the log says whether it has turned.
 */
export function turretMayTurn(
  unit: IUnitGameState,
  turret: VehicleTurret,
  events: readonly IGameEvent[] = [],
  turn?: number,
): boolean {
  if (
    unit.combatState?.kind !== 'vehicle' ||
    !hasAvailableTurret(unit) ||
    !getUnitOperability(unit).canAct
  )
    return false;
  const { state } = unit.combatState;
  if (turret === 'main')
    return (
      !isPrimaryTurretLocked(state) &&
      (unit.secondaryFacing ?? unit.facing) === unit.facing
    );
  return (
    hasTwoTurrets(unit) &&
    !isSecondaryTurretLocked(state) &&
    !events.some(
      (event) =>
        event.turn === turn &&
        event.type === GameEventType.FacingChanged &&
        (event.payload as IFacingChangedPayload).unitId === unit.id &&
        (event.payload as IFacingChangedPayload).frontTurretFacing !==
          undefined,
    )
  );
}

/** The facing the turret points now. */
export function turretFacingOf(
  unit: IUnitGameState,
  turret: VehicleTurret,
): Facing {
  return turret === 'front'
    ? (frontTurretFacingOf(unit) ?? unit.facing)
    : (unit.secondaryFacing ?? unit.facing);
}
