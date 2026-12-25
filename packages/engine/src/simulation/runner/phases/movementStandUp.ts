import type { D6Roller } from '@/utils/gameplay/hitLocation';

import {
  GamePhase,
  type IGameState,
  type IMovementCapability,
  MovementType,
} from '@/types/gameplay';
import { releaseChainWhipOnMove } from '@/utils/gameplay/attackLinks';
import {
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents/statusChecks';
import { canUnitGoProne } from '@/utils/gameplay/gameSessionProne';
import { getHeatAdjustedMovementCapability } from '@/utils/gameplay/movement/calculations';
import { isMekStyleHullDownExitCapability } from '@/utils/gameplay/movement/hullDownExit';
import {
  mayMoveOnAfterFall,
  mpSpentBeforeFall,
} from '@/utils/gameplay/movement/movingOnAfterFall';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { isStuckMovementBlocked } from '@/utils/gameplay/movement/stuckState';
import {
  canStand,
  getStandingCost,
} from '@/utils/gameplay/movement/validation';
import {
  createStandingUpPSR,
  resolvePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { projectPsrResolutionTarget } from '@/utils/gameplay/pilotingSkillRolls/eventTargets';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';
import { projectStandUpPsr } from '@/utils/gameplay/standUpRules';

import {
  DEFAULT_COMPONENT_DAMAGE,
  DEFAULT_PILOTING,
} from '../SimulationRunnerConstants';
import { applyRunnerUnitFall, type IRunnerFallContext } from './runnerUnitFall';

/**
 * Determine whether a prone runner unit can legally attempt an in-place
 * stand-up this movement phase using shared movement/posture/PSR owners.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * - `GetUpStep.java:61-64`, `MoveStep.java:2428-2431,2466,2499,2680-2685`:
 *   ground MP must cover `runMP == 1 ? 1 : 2` and entity must not be stuck.
 * - `MoveStep.java:2622-2633,2668-2676`, `Entity.java:9083-9089`,
 *   `Mek.java:6997-7011`: destroyed gyro, destroyed leg + both arms on a
 *   BipedMek, or 0 effective walk MP (even with jump jets) block standing up.
 */
export function canAttemptRunnerStandUp(options: {
  readonly unit: IGameState['units'][string];
  readonly capability: IMovementCapability;
  readonly validationHeat?: number;
  readonly optionalRules?: readonly string[];
}): boolean {
  const { unit, capability, validationHeat = 0, optionalRules } = options;
  if (
    !unit.prone ||
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    unit.shutdown ||
    !unit.pilotConscious
  ) {
    return false;
  }
  if (isStuckMovementBlocked(unit, MovementType.Walk)) {
    return false;
  }
  if (
    !canUnitGoProne({
      unitType: unit.unitType,
      prone: false,
      isStuck: false,
    })
  ) {
    return false;
  }

  const runtimeCapability =
    resolveRuntimeMovementCapability(unit, capability) ?? capability;
  if (!isMekStyleHullDownExitCapability(runtimeCapability)) {
    return false;
  }

  const effectiveCapability =
    validationHeat > 0
      ? getHeatAdjustedMovementCapability(runtimeCapability, validationHeat)
      : runtimeCapability;

  const standUpPsr = projectStandUpPsr({
    unitState: unit,
    unitPiloting: unit.piloting ?? DEFAULT_PILOTING,
    movementCapability: effectiveCapability,
    optionalRules,
  });
  if (standUpPsr.impossibleReason !== undefined) {
    return false;
  }

  if (
    !canStand(
      {
        unitId: unit.id,
        coord: unit.position,
        facing: unit.facing,
        prone: true,
      },
      effectiveCapability,
    )
  ) {
    return false;
  }

  const standingCost = getStandingCost(effectiveCapability);
  return (
    Math.max(effectiveCapability.walkMP, effectiveCapability.runMP) >=
    standingCost
  );
}

/**
 * Roll to stand. A failure is a fall where the unit stands, with the damage
 * and pilot roll of any other (MegaMek 48fcb2f64
 * MovePathHandler.java:3037-3066).
 */
export function resolveRunnerStandUpAttempt(
  options: IRunnerFallContext & {
    currentState: IGameState;
    unitId: string;
    d6Roller: D6Roller;
  },
): IGameState {
  const { currentState, d6Roller, events, gameId, unitId } = options;
  const unit = currentState.units[unitId];
  if (!unit?.prone || unit.destroyed) return currentState;

  const psr = createStandingUpPSR(unitId);
  const phase = currentState.phase ?? GamePhase.Movement;
  events.push(
    createPSRTriggeredEvent(
      gameId,
      events.length,
      currentState.turn,
      phase,
      unitId,
      psr.reason,
      psr.additionalModifier,
      psr.triggerSource,
      unit.piloting ?? DEFAULT_PILOTING,
      psr.reasonCode,
    ),
  );

  const result = resolvePSR(
    unit.piloting ?? DEFAULT_PILOTING,
    psr,
    unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
    unit.pilotWounds,
    d6Roller,
    buildPsrUnitModifierInputs({
      ...unit,
      criticalSlotManifest:
        options.manifestsByUnit?.get(unitId) ?? unit.criticalSlotManifest,
    }),
  );
  const modifiers = result.modifiers.reduce(
    (total, modifier) => total + modifier.value,
    0,
  );
  events.push(
    createPSRResolvedEvent({
      gameId,
      sequence: events.length,
      turn: currentState.turn,
      phase,
      unitId,
      ...projectPsrResolutionTarget(result),
      roll: result.roll,
      modifiers,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
    }),
  );

  if (!result.passed) {
    return applyRunnerUnitFall(currentState, options, {
      unitId,
      pilotingTarget: result.targetNumber,
      d6Roller,
      reason: psr.reason,
      reasonCode: psr.reasonCode,
    });
  }
  events.push(
    createUnitStoodEvent(
      gameId,
      events.length,
      currentState.turn,
      phase,
      unitId,
      result.roll,
      result.targetNumber,
    ),
  );

  const stood = {
    ...currentState,
    units: {
      ...currentState.units,
      [unitId]: {
        ...unit,
        prone: false,
        pendingPSRs: [],
      },
    },
  };
  return releaseChainWhipOnMove(stood, unitId, 1);
}

/**
 * A failed stand is a fall: try again while the unit may move on. The runner
 * records no order for a stand in place, so it counts the MP here.
 */
export function resolveRunnerStandUps(
  options: Parameters<typeof resolveRunnerStandUpAttempt>[0],
  capability: IMovementCapability,
): IGameState {
  const { unitId } = options;
  const spent = mpSpentBeforeFall(options.currentState.units[unitId]!);
  const state = resolveRunnerStandUpAttempt(options);
  const unit = state.units[unitId]!;
  const after: IGameState = {
    ...state,
    units: {
      ...state.units,
      [unitId]: {
        ...unit,
        movingOnAfterFall: unit.prone
          ? {
              mpSpent: spent + getStandingCost(capability),
              hexesMoved: unit.hexesMovedThisTurn,
            }
          : undefined,
      },
    },
  };
  return mayMoveOnAfterFall(after.units[unitId], capability)
    ? resolveRunnerStandUps({ ...options, currentState: after }, capability)
    : endRunnerMovingOn(after, unitId);
}

/** Forget the MP a finished move had used. */
function endRunnerMovingOn(state: IGameState, unitId: string): IGameState {
  const unit = state.units[unitId];
  if (!unit?.movingOnAfterFall) return state;
  const { movingOnAfterFall: _ended, ...rest } = unit;
  return { ...state, units: { ...state.units, [unitId]: rest } };
}

/** A unit that fell on the way may move on: the runner has it stand. */
export function resolveRunnerMovingOn(
  options: Parameters<typeof resolveRunnerStandUpAttempt>[0],
  capability: IMovementCapability,
): IGameState {
  const { currentState, optionalRules, unitId } = options;
  const fallen = currentState.units[unitId]!;
  return mayMoveOnAfterFall(fallen, capability) &&
    canAttemptRunnerStandUp({
      unit: fallen,
      capability,
      validationHeat: fallen.heat,
      optionalRules,
    })
    ? resolveRunnerStandUps(options, capability)
    : endRunnerMovingOn(currentState, unitId);
}
