import type { D6Roller } from '@/utils/gameplay/hitLocation';

import {
  type Facing,
  type IGameState,
  type IMovementDeclaredPayload,
  type IMovementCapability,
  MovementType,
} from '@/types/gameplay';
import { releaseChainWhipOnMove } from '@/utils/gameplay/attackLinks';
import { createMovementDeclaredEvent } from '@/utils/gameplay/gameEvents/movementDeclared';
import {
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
  createUnitStoodEvent,
} from '@/utils/gameplay/gameEvents/statusChecks';
import { canUnitGoProne } from '@/utils/gameplay/gameSessionProne';
import { applyMovementDeclared } from '@/utils/gameplay/gameState/actionLocking';
import { getHeatAdjustedMovementCapability } from '@/utils/gameplay/movement/calculations';
import { isMekStyleHullDownExitCapability } from '@/utils/gameplay/movement/hullDownExit';
import {
  mayMoveOnAfterFall,
  mayStandAfterFall,
  orderOfTheTurn,
} from '@/utils/gameplay/movement/movingOnAfterFall';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  inPlaceStandUpPlan,
  standInPlaceOrder,
} from '@/utils/gameplay/movement/standInPlace';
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
    // Read only for what makes standing impossible.
    grid: undefined,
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

type IRunnerStandUpOptions = IRunnerFallContext & {
  currentState: IGameState;
  unitId: string;
  d6Roller: D6Roller;
};

/**
 * Roll to stand. A failure is a fall where the unit stands, with the damage
 * and pilot roll of any other (MegaMek 48fcb2f64
 * MovePathHandler.java:3037-3066). `record` writes the order of the try, after
 * the roll and before any fall.
 */
function resolveRunnerStandUpAttempt(
  options: IRunnerStandUpOptions,
  record: (state: IGameState, succeeded: boolean) => IGameState,
): IGameState {
  const { currentState, d6Roller, events, gameId, unitId } = options;
  const unit = currentState.units[unitId];
  if (!unit?.prone || unit.destroyed) return currentState;

  const psr = createStandingUpPSR(unitId);
  const phase = currentState.phase;
  events.push(
    createPSRTriggeredEvent({
      gameId,
      sequence: events.length,
      turn: currentState.turn,
      phase,
      unitId,
      reason: psr.reason,
      additionalModifier: psr.additionalModifier,
      triggerSource: psr.triggerSource,
      basePilotingSkill: unit.piloting ?? DEFAULT_PILOTING,
      reasonCode: psr.reasonCode,
    }),
  );

  const result = resolvePSR({
    pilotingSkill: unit.piloting ?? DEFAULT_PILOTING,
    psr,
    componentDamage: unit.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
    pilotWounds: unit.pilotWounds,
    diceRoller: d6Roller,
    ...buildPsrUnitModifierInputs(
      {
        ...unit,
        criticalSlotManifest:
          options.manifestsByUnit?.get(unitId) ?? unit.criticalSlotManifest,
      },
      { grid: options.grid },
    ),
    optionalRules: options.optionalRules,
  });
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
    return applyRunnerUnitFall(record(currentState, false), options, {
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
  return record(releaseChainWhipOnMove(stood, unitId, 1), true);
}

/**
 * Record the order of a stand in place, as the live computer's battle does, so
 * the heat phase counts its movement heat and the MP used carries over a fall.
 */
function recordRunnerStand(
  state: IGameState,
  options: IRunnerStandUpOptions,
  before: IGameState['units'][string],
  capability: IMovementCapability,
  succeeded: boolean,
): IGameState {
  const { events, gameId, unitId } = options;
  const plan = inPlaceStandUpPlan(before, capability);
  const order = standInPlaceOrder(
    before,
    capability,
    { movementType: plan.movementType, mpUsed: plan.standingCost },
    succeeded,
  );
  const { heatGenerated, ...ofTheTurn } = orderOfTheTurn(
    { events, currentState: state },
    before,
    {
      heatGenerated: order.heatGenerated,
      hexesMoved: order.options.hexesMoved,
      standFailed: !succeeded,
    },
  );
  const event = createMovementDeclaredEvent({
    gameId,
    sequence: events.length,
    turn: state.turn,
    unitId,
    from: before.position,
    to: before.position,
    facing: before.facing as Facing,
    movementType: order.movementType,
    mpUsed: order.mpUsed,
    heatGenerated,
    path: [before.position],
    options: { ...order.options, ...ofTheTurn },
  });
  events.push(event);
  // Read the order as the replay of this log does: its heat waits for the heat
  // phase, and the runner keeps no lock state.
  const { units } = applyMovementDeclared(
    { ...state, directResolution: true },
    event.payload as IMovementDeclaredPayload,
  );
  return { ...state, units };
}

/** A failed stand is a fall: try again while the unit may move on. */
export function resolveRunnerStandUps(
  options: IRunnerStandUpOptions,
  capability: IMovementCapability,
): IGameState {
  const before = options.currentState.units[options.unitId]!;
  const after = resolveRunnerStandUpAttempt(options, (state, succeeded) =>
    recordRunnerStand(state, options, before, capability, succeeded),
  );
  return resolveRunnerMovingOn({ ...options, currentState: after }, capability);
}

/** Forget the MP a finished move had used. */
export function endRunnerMovingOn(
  state: IGameState,
  unitId: string,
): IGameState {
  const unit = state.units[unitId];
  if (!unit?.movingOnAfterFall) return state;
  const { movingOnAfterFall: _ended, ...rest } = unit;
  return { ...state, units: { ...state.units, [unitId]: rest } };
}

/**
 * A unit that fell may move on: the runner has it stand. It gives no other
 * order then, so it ends the move when it cannot.
 */
export function resolveRunnerMovingOn(
  options: IRunnerStandUpOptions,
  capability: IMovementCapability,
): IGameState {
  const { currentState, optionalRules, unitId } = options;
  const fallen = currentState.units[unitId]!;
  return mayMoveOnAfterFall(fallen, capability, optionalRules) &&
    mayStandAfterFall(fallen, capability) &&
    canAttemptRunnerStandUp({
      unit: fallen,
      capability,
      validationHeat: fallen.heat,
      optionalRules,
    })
    ? resolveRunnerStandUps(options, capability)
    : endRunnerMovingOn(currentState, unitId);
}
