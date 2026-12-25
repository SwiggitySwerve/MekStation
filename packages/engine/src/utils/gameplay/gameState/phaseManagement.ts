import {
  GamePhase,
  type IGameEvent,
  type IGameState,
  type IInitiativeOrderSetPayload,
  type IInitiativeRolledPayload,
  type IPhaseChangedPayload,
  type IUnitGameState,
  LockState,
} from '@/types/gameplay';
import { afterStrike } from '@/utils/gameplay/aerospace/flightAttack';
import { aircraftNewRound } from '@/utils/gameplay/aerospace/flightState';
import { withoutLostQuarry } from '@/utils/gameplay/bloodStalker';
import { crippledLastTurn } from '@/utils/gameplay/crippledUnit';
import { sweepINarcPods } from '@/utils/gameplay/iNarcPodSweep';
import {
  clearPendingMovementCosts,
  perTurnMovementFields,
} from '@/utils/gameplay/movement/perTurnMovementState';
import { resetPerTurnUnitFields } from '@/utils/gameplay/perTurnUnitFields';
import { afterMovementRadicalHeatSinks } from '@/utils/gameplay/radicalHeatSinks';
import { withoutSearchlightGlare } from '@/utils/gameplay/searchlights';
import { advanceVehicleCrewStun } from '@/utils/gameplay/vehicleCrewStun';

import { advanceDemolition, chargesAfterFire } from '../demolitionState';

/**
 * Drops what lasts for one phase. Taking fields off copies the whole unit
 * several times slower than a plain spread, so a unit without them is kept.
 */
function withoutPhaseMarks(
  unit: IUnitGameState,
  keepsDodge: boolean,
): IUnitGameState {
  if (!('isDodging' in unit) && !('sitsOutPhase' in unit)) return unit;
  const { isDodging, sitsOutPhase: _satOut, ...rest } = unit;
  return isDodging && keepsDodge ? { ...rest, isDodging } : rest;
}

export function applyPhaseChanged(
  state: IGameState,
  event: IGameEvent,
  payload: IPhaseChangedPayload,
): IGameState {
  const startsNextTurn =
    payload.toPhase === GamePhase.Initiative && event.turn > state.turn;
  // Pods come off before this turn's new ones go on.
  const phaseState = startsNextTurn
    ? applyTurnStarted(sweepINarcPods(state, payload.sweptINarcPods), event)
    : state;
  const entersMovement = payload.toPhase === GamePhase.Movement;
  const units = { ...phaseState.units };
  for (const [unitId, held] of Object.entries(units)) {
    const kept = withoutSearchlightGlare(
      withoutLostQuarry(held, phaseState.units),
    );
    const struck =
      state.phase === GamePhase.WeaponAttack ? afterStrike(kept) : kept;
    // A dodge lasts for the turn's physical attacks (TWGameManager.java:1578),
    // which shooting may split in two.
    const unit = withoutPhaseMarks(
      struck,
      payload.toPhase === GamePhase.WeaponAttack ||
        payload.toPhase === GamePhase.PhysicalAttack,
    );
    units[unitId] = entersMovement
      ? clearPendingMovementCosts({
          ...unit,
          lockState: LockState.Pending,
          pendingAction: undefined,
          damageThisPhase: 0,
          ...perTurnMovementFields(unit, { advanceBoosterCounters: false }),
          isSpotting: false,
          spotTargetId: undefined,
        })
      : {
          ...unit,
          lockState: LockState.Pending,
          pendingAction: undefined,
          damageThisPhase: 0,
        };
    if (payload.toPhase === GamePhase.WeaponAttack)
      units[unitId] = afterMovementRadicalHeatSinks(units[unitId]!);
    if (payload.sittingOut?.includes(unitId))
      units[unitId] = { ...units[unitId]!, sitsOutPhase: payload.toPhase };
  }

  return {
    ...phaseState,
    ...chargesAfterFire(phaseState, units),
    phase: payload.toPhase,
    activationIndex: 0,
    units,
    turnEvents: startsNextTurn
      ? phaseState.turnEvents
      : [...state.turnEvents, event],
  };
}

/**
 * A direct-resolution log names its phase only on each event. Keep the state on
 * that phase, and zero the phase damage at the first event of a weapon,
 * physical or heat phase, as `TWGameManager.resetEntityPhase` does at every
 * phase (TWGameManager.java:1572-1573). The turn start zeroes the movement
 * phase; the End phase keeps what the runner still holds.
 */
export function applyStampedPhase(
  state: IGameState,
  phase: GamePhase,
): IGameState {
  if (phase === state.phase) return state;
  if (
    phase !== GamePhase.WeaponAttack &&
    phase !== GamePhase.PhysicalAttack &&
    phase !== GamePhase.Heat
  )
    return { ...state, phase };
  const units = { ...state.units };
  for (const [unitId, held] of Object.entries(units)) {
    const dark = withoutSearchlightGlare(held);
    const unit =
      phase === GamePhase.WeaponAttack
        ? afterMovementRadicalHeatSinks(dark)
        : afterStrike(dark);
    units[unitId] = unit.damageThisPhase
      ? { ...unit, damageThisPhase: 0 }
      : unit;
  }
  return { ...state, phase, units };
}

export function applyTurnStarted(
  state: IGameState,
  event: IGameEvent,
): IGameState {
  if (event.turn <= state.turn) return state;

  const { sweptINarcPods } = event.payload as { sweptINarcPods?: string[] };
  const units = { ...sweepINarcPods(state, sweptINarcPods).units };
  for (const [unitId, held] of Object.entries(units)) {
    // Clear any PSRs that
    // survived the prior turn's End phase (a defensive reset — the
    // End phase's `resolvePendingPSRs` should have drained them, but
    // if a caller advanced past End without resolving, a stale queue
    // would carry into a fresh turn). TW p.52: PSRs do not persist
    // across turn boundaries.
    // advanceVehicleCrewStun (C14) and aircraftNewRound are once-per-round
    // steps of their own, not part of the shared per-turn unit fields.
    units[unitId] = advanceVehicleCrewStun(
      advanceDemolition(
        resetPerTurnUnitFields(aircraftNewRound(held, event.turn), {
          presence: 'explicit',
        }),
      ),
    );
    // A new round counts toward a tired crew's fatigue (Entity.java:8224).
    units[unitId] = {
      ...units[unitId],
      ...(held.crewFatigue && {
        crewFatigue: {
          ...held.crewFatigue,
          round:
            (held.crewFatigue.round ?? state.turn) + event.turn - state.turn,
        },
      }),
      ...crippledLastTurn(held, state.turn),
    };
  }

  return {
    ...state,
    turn: event.turn,
    ...(state.sequencedTurns
      ? { firstMover: undefined, initiativeWinner: undefined }
      : {}),
    ...(state.sideOrder ? { sideOrder: undefined } : {}),
    phase: GamePhase.Initiative,
    activationIndex: 0,
    units,
    turnEvents: [event],
  };
}

export function applyInitiativeRolled(
  state: IGameState,
  payload: IInitiativeRolledPayload,
): IGameState {
  return {
    ...state,
    initiativeWinner: payload.winner,
    // In release 4 the roll records the default order for automation. Only
    // InitiativeOrderSet commits a side, including when the winner defers.
    firstMover: state.sequencedTurns ? undefined : payload.movesFirst,
  };
}

export function applyInitiativeOrderSet(
  state: IGameState,
  payload: Pick<IInitiativeOrderSetPayload, 'winner' | 'firstMover' | 'order'>,
): IGameState {
  return {
    ...state,
    initiativeWinner: payload.winner,
    firstMover: payload.firstMover,
    ...(payload.order ? { sideOrder: payload.order } : {}),
    activationIndex: 0,
  };
}
