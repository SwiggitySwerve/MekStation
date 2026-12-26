import type { IUnitGameState } from '@/types/gameplay';

import { nextTurnImpHits } from './damage/improvedMagneticPulse';
import { attachPendingPods } from './designatorMarkers';
import {
  markSwitchedGear,
  nextTurnSwitchedGear,
} from './gameState/switchedEquipmentState';
import { nextTurnGhostTargets } from './ghostTargetState';
import {
  clearPendingMovementCosts,
  perTurnMovementFields,
} from './movement/perTurnMovementState';
import { advanceEmpShutdownTurns } from './shutdownStartup';
import { nextTurnShock } from './tasers';

/**
 * How a turn-boundary reset writes the fields it clears.
 *
 * - `explicit` is the reducer's shape (`applyTurnStarted`): every cleared field
 *   is written, so a unit that never carried it gains `false`/`0`/`undefined`.
 * - `sparse` is the simulation runner's shape (`resetTurnState`): a field the
 *   unit never carried stays absent.
 *
 * Both shapes exist because normalizing them would change serialized unit
 * state, and so replay digests. `resetPerTurnMovementState` already makes the
 * same trade (`sprintedThisTurn` stays absent for dormant units); this keeps
 * that precedent rather than choosing a winner.
 *
 * Both shapes clear spotting and cargo handling (MegaMek 48fcb2f64
 * `Entity.newRound`, Entity.java:8097-8098 and 8126-8127); `sparse` does so
 * only for a unit that carries the field.
 */
export type PerTurnResetPresence = 'explicit' | 'sparse';

/**
 * The per-turn unit fields both turn-boundary paths clear, in one place.
 *
 * Callers: the reducer's `applyTurnStarted` (interactive session,
 * `GameEngine.runToCompletion`, multiplayer, P2P and replay) and the runner's
 * `resetTurnState` (swarm, batch, validate-combat).
 *
 * Deliberately not owned here:
 * - `damageThisPhase` for the `sparse` shape: both paths now zero it per phase
 *   (MegaMek `TWGameManager.resetEntityPhase`); the runner does it as each phase
 *   begins (`resetPhaseDamage`) and at its own turn reset. The `explicit` shape
 *   zeroes it too (C7 D8);
 * - `lockState` / `pendingAction`: the interactive lock protocol, reducer only;
 * - persistent state (stuck, posture, shutdown, wounds, retreat, ...).
 *
 * Movement-entry cleanup keeps calling `resetPerTurnMovementState` with
 * `advanceBoosterCounters: false`.
 */
export function resetPerTurnUnitFields(
  unit: IUnitGameState,
  options: { readonly presence: PerTurnResetPresence },
): IUnitGameState {
  const explicit = options.presence === 'explicit';
  const next = clearPendingMovementCosts({
    ...nextTurnGhostTargets(attachPendingPods(unit)),
    ...perTurnMovementFields(unit),
    weaponsFiredThisTurn: [],
    pendingPSRs: [],
    // A stealth armor order takes effect now (ArmorType.java:964).
    ...(unit.pendingStealthArmorOn !== undefined
      ? {
          stealthArmorOn: unit.pendingStealthArmorOn,
          pendingStealthArmorOn: undefined,
        }
      : {}),
    // So does an ECM mode order (MiscType.java, setInstantModeSwitch(false)).
    ...(unit.pendingECMMode !== undefined
      ? { ecmMode: unit.pendingECMMode, pendingECMMode: undefined }
      : {}),
    ...(unit.pendingVariableRangeMode !== undefined
      ? {
          variableRangeMode: unit.pendingVariableRangeMode,
          pendingVariableRangeMode: undefined,
        }
      : {}),
    ...nextTurnSwitchedGear(unit),
    ...nextTurnImpHits(unit),
    ...nextTurnShock(unit),
    ...(unit.clearingJams ? { clearingJams: undefined } : {}),
    ...(unit.cameOffHost ? { cameOffHost: undefined } : {}),
    ...(unit.minelaying ? { minelaying: undefined } : {}),
    ...(unit.madeMovementAttackThisTurn
      ? { madeMovementAttackThisTurn: undefined }
      : {}),
    ...(unit.firedTag ? { firedTag: undefined } : {}),
    // Mek.java:1270: a grapple made last round is this round's to keep.
    ...(unit.grappledThisRound ? { grappledThisRound: false } : {}),
    ...(explicit || unit.isLoadingOrUnloadingCargo !== undefined
      ? { isLoadingOrUnloadingCargo: false }
      : {}),
    tagDesignated: false,
    ...(unit.taggedBy ? { taggedBy: undefined } : {}),
    externalHeatThisTurn: 0,
    pendingExternalHeat: 0,
    ...(explicit
      ? {
          empInterferenceTurns: decrementEmpInterference(
            unit.empInterferenceTurns ?? 0,
          ),
          empShutdownTurns: advanceEmpShutdownTurns(unit.empShutdownTurns),
          isSpotting: false,
          spotTargetId: undefined,
          // A bare TurnStarted (the runner's log has no
          // PhaseChanged) must not leave damage from the last phase of the
          // previous turn behind.
          damageThisPhase: 0,
        }
      : {
          ...(unit.isSpotting !== undefined ? { isSpotting: false } : {}),
          ...(unit.spotTargetId !== undefined
            ? { spotTargetId: undefined }
            : {}),
          ...(unit.empInterferenceTurns !== undefined
            ? {
                empInterferenceTurns: decrementEmpInterference(
                  unit.empInterferenceTurns,
                ),
              }
            : {}),
          ...(unit.empShutdownTurns !== undefined
            ? {
                empShutdownTurns: advanceEmpShutdownTurns(
                  unit.empShutdownTurns,
                ),
              }
            : {}),
        }),
  });
  return markSwitchedGear(next);
}

/** MegaMek 48fcb2f64 Entity.newRound: `empInterferenceRounds--`, floored at 0. */
function decrementEmpInterference(remaining: number): number {
  return Math.max(0, Math.trunc(remaining) - 1);
}
