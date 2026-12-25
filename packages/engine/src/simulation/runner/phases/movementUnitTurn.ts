import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { getHeatMovementPenalty } from '@/constants/heat';
import { chooseAIBombs } from '@/engine/aiBombing';
import { sparedBy } from '@/engine/aiHonor';
import {
  type Facing,
  GameEventType,
  GamePhase,
  type IEnvironmentalConditions,
  type IGameEvent,
  type IGameState,
  type IHexGrid,
  type IMovementCapability,
  type IMovementDeclaredPayload,
  MovementType,
} from '@/types/gameplay';
import { flyByComputer } from '@/utils/gameplay/aerospace/flightAction';
import { isInFlight } from '@/utils/gameplay/aerospace/flightState';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { isHeldByChainWhip } from '@/utils/gameplay/chainWhipHold';
import { createMovementInvalidEvent } from '@/utils/gameplay/gameEvents/movement';
import {
  canUnitGoProne,
  getGoProneMpCost,
} from '@/utils/gameplay/gameSessionProne';
import { movementInvalidReasonFromValidation } from '@/utils/gameplay/movement/commitValidation';
import { resolveMovementCapabilityWithUnitLegProfile } from '@/utils/gameplay/movement/lateralShift';
import {
  mayMoveOnAfterFall,
  mayStandAfterFall,
} from '@/utils/gameplay/movement/movingOnAfterFall';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { applyChangedSessionTerrain } from '@/utils/gameplay/sessionTerrain';
import { entryAt } from '@/utils/indexed';

import type { IMovementEvent } from '../../ai/AIPlayerEvents';
import type { IWeapon } from '../../ai/types';

import { shouldClearRotaryJams } from '../../ai/AIUnitOrders';
import { requestAIMovement, type IAIPlayer } from '../../ai/IAIPlayer';
import { applyMovementEvent } from '../SimulationRunnerState';
import {
  createMovementCapability,
  recordedOpening,
  toAIUnitState,
} from '../SimulationRunnerSupport';
import {
  commitValidatedMovement,
  planRunnerMovementLeg,
} from './movementCommit';
import {
  canAttemptRunnerStandUp,
  endRunnerMovingOn,
  resolveRunnerStandUp,
} from './movementStandUp';
import { applyRunnerCombatLog } from './runnerUnitFall';
import { shakeOffRunnerSwarm } from './swarmTurn';
import { createGameEvent } from './utils';
import { orderJamCleared } from './weaponAttackJams';

type MovementUnit = IGameState['units'][string];
type MovementCommandPayload = IMovementEvent['payload'];

interface MovementCapabilityContext {
  readonly capability: IMovementCapability;
  readonly validationHeat: number;
}

interface MovementUnitTurnOptions {
  currentState: IGameState;
  unitId: string;
  botPlayer: IAIPlayer;
  grid: IHexGrid;
  events: IGameEvent[];
  gameId: string;
  weaponsByUnit?: ReadonlyMap<string, readonly IWeapon[]>;
  movementCapabilitiesByUnit?: ReadonlyMap<string, IMovementCapability>;
  environmentalConditions?: IEnvironmentalConditions;
  optionalRules?: readonly string[];
  d6Roller: () => number;
  /** Critical slots by unit; a failed stand-up or booster can damage them. */
  manifestsByUnit?: Map<string, CriticalSlotManifest>;
}

export function runMovementUnitTurn(
  options: MovementUnitTurnOptions,
): IGameState {
  const {
    unitId,
    botPlayer,
    events,
    gameId,
    weaponsByUnit,
    movementCapabilitiesByUnit,
    environmentalConditions,
    optionalRules,
    d6Roller,
  } = options;
  let { currentState } = options;
  let unit = currentState.units[unitId];
  if (!unit || shouldSkipMovementUnit(unit)) return currentState;
  const spared = sparedBy({ currentState, events }, unit.side);
  if (isInFlight(unit)) {
    const enemies = Object.values(currentState.units).filter(
      ({ id, side }) => side !== unit?.side && !spared.has(id),
    );
    const bombs = chooseAIBombs({ currentState }, unit);
    return applyRunnerCombatLog(currentState, options, unitId, (log) =>
      flyByComputer(log, unitId, enemies, options.grid, bombs).events.slice(
        log.events.length,
      ),
    );
  }
  // A unit that clears a jam still moves, at a walk at most.
  if (shouldClearRotaryJams(unit, weaponsByUnit?.get(unitId) ?? [])) {
    currentState = orderJamCleared(currentState, events, gameId, unitId);
    unit = entryAt(currentState.units, unitId);
  }

  // Prior activations can change both the origin and the occupants of a route.
  const grid = gridWithUnitOccupants(
    options.grid,
    currentState.units,
    unit,
    movementCapabilitiesByUnit,
    currentState,
  );
  const capabilityContext = movementCapabilityContext(
    unit,
    movementCapabilitiesByUnit?.get(unitId),
  );
  const shaken = unit.movingOnAfterFall
    ? undefined
    : shakeOffRunnerSwarm(
        currentState,
        { ...options, grid },
        unitId,
        capabilityContext.capability,
        d6Roller,
        movementCapabilitiesByUnit,
      );
  if (shaken) return shaken;
  const aiUnit = toAIUnitState(unit, weaponsByUnit?.get(unitId));
  const opening = recordedOpening(events);
  const moveEvent = requestAIMovement(
    botPlayer,
    aiUnit,
    grid,
    capabilityContext.capability,
    Object.values(currentState.units)
      .filter((other) => other.side !== unit.side && !spared.has(other.id))
      .map((other) =>
        toAIUnitState(other, weaponsByUnit?.get(other.id), opening),
      )
      .filter((other) => !other.destroyed),
    {
      environmentalConditions,
      optionalRules,
    },
  );

  if (moveEvent && isGoProneMovementPayload(moveEvent.payload)) {
    return resolveGoProneMovement({
      currentState,
      events,
      gameId,
      unitId,
      unit,
    });
  }

  const validationCapability =
    resolveMovementCapabilityWithUnitLegProfile(
      unit,
      capabilityContext.capability,
    ) ?? capabilityContext.capability;
  if (
    unit.prone &&
    (!canAttemptRunnerStandUp({
      unit,
      capability: validationCapability,
      validationHeat: capabilityContext.validationHeat,
      optionalRules,
    }) ||
      (unit.movingOnAfterFall &&
        !mayStandAfterFall(unit, validationCapability)))
  ) {
    return currentState;
  }

  /** Whatever cut the order short, it picks its next with the MP it has left. */
  const endOrder = (after: IGameState): IGameState =>
    endRunnerMovingOn(
      mayMoveOnAfterFall(
        after.units[unitId],
        validationCapability,
        optionalRules,
      )
        ? runMovementUnitTurn({ ...options, currentState: after })
        : after,
      unitId,
    );
  const standUp = (state: IGameState, goesOn?: boolean): IGameState =>
    resolveRunnerStandUp(
      { ...options, currentState: state, grid },
      validationCapability,
      goesOn,
    );

  // MegaMek ranks standing up and going on with any other path
  // (MovePath.java:1688-1701, Princess.java:4005), see aiMovementResolution.ts.
  if (!moveEvent) {
    return unit.prone ? endOrder(standUp(currentState)) : currentState;
  }

  const {
    validation,
    turnRules,
    startsAfterStanding,
    hullDownExitAttempt,
    movementContext,
  } = planRunnerMovementLeg({
    grid,
    unitId,
    unit,
    payload: moveEvent.payload,
    validationCapability,
    validationHeat: capabilityContext.validationHeat,
    environmentalConditions,
    optionalRules,
  });

  if (
    unit.prone &&
    (!validation.valid ||
      moveEvent.payload.movementType === MovementType.Stationary)
  ) {
    return endOrder(standUp(currentState));
  }
  if (!validation.valid) {
    emitInvalidMovementEvent({
      currentState,
      events,
      gameId,
      unitId,
      unit,
      payload: moveEvent.payload,
      error: validation.error,
      mpCost: validation.mpCost,
      heatGenerated: validation.heatGenerated,
    });
    return currentState;
  }

  let mayMove = true;
  const boostedState = applyRunnerCombatLog(
    currentState,
    options,
    unitId,
    (log) => {
      const checked = appendMovementBoosterChecks(
        log,
        {
          unit,
          capability: validationCapability,
          movementType: moveEvent.payload.movementType,
          mpUsed: validation.mpCost,
          heatPenalty: getHeatMovementPenalty(capabilityContext.validationHeat),
          optionalRules,
        },
        () => d6Roller,
      );
      mayMove = checked.mayMove;
      return checked.session.events.slice(log.events.length);
    },
  );
  // The unit has not moved: it plans again with whatever MP it has left.
  if (!mayMove) {
    return runMovementUnitTurn({ ...options, currentState: boostedState });
  }

  let readyState = boostedState;
  if (unit.prone) {
    readyState = standUp(boostedState, true);
    // A failed stand is a fall: with MP left it tries again.
    if (entryAt(readyState.units, unitId).prone) return endOrder(readyState);
  }

  const moved = commitValidatedMovement({
    currentState: readyState,
    events,
    gameId,
    grid,
    unitId,
    // As it was planned: lying down, when it stood up for this move.
    unit: entryAt(boostedState.units, unitId),
    payload: moveEvent.payload,
    validationCapability,
    mpCost: validation.mpCost,
    heatGenerated: validation.heatGenerated,
    path: validation.path,
    pathPlanned: true,
    turnRules,
    startsAfterStanding,
    hullDownExitAttempt,
    movementContext,
    environmentalConditions,
    optionalRules,
    d6Roller,
    manifestsByUnit: options.manifestsByUnit,
  });
  applyChangedSessionTerrain(
    options.grid,
    { currentState: readyState },
    { currentState: moved },
  );
  return endOrder(moved);
}

function shouldSkipMovementUnit(unit: MovementUnit): boolean {
  return (
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    unit.shutdown ||
    !unit.pilotConscious ||
    isHeldByChainWhip(unit) ||
    // It moves with its host.
    swarmHostId(unit) !== undefined
  );
}

function movementCapabilityContext(
  unit: MovementUnit,
  providedCapability: IMovementCapability | undefined,
): MovementCapabilityContext {
  const baseCapability = providedCapability ?? createMovementCapability();

  return {
    capability:
      resolveRuntimeMovementCapability(unit, baseCapability) ?? baseCapability,
    validationHeat: unit.heat,
  };
}

function isGoProneMovementPayload(
  payload: MovementCommandPayload | undefined,
): boolean {
  return payload?.steps?.some((step) => step.kind === 'goProne') ?? false;
}

function resolveGoProneMovement(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  unit: MovementUnit;
}): IGameState {
  const { currentState, events, gameId, unitId, unit } = options;
  if (!canUnitGoProne(unit)) return currentState;

  const payload = createGoPronePayload(unitId, unit);
  const nextState = applyMovementEvent(currentState, unitId, {
    to: payload.to,
    facing: payload.facing,
    movementType: payload.movementType,
    mpUsed: payload.mpUsed,
    hexesMoved: payload.hexesMoved,
    steps: payload.steps,
  });
  events.push(
    createGameEvent(
      gameId,
      events.length,
      GameEventType.MovementDeclared,
      nextState.turn,
      GamePhase.Movement,
      payload,
      unitId,
    ),
  );
  return nextState;
}

function createGoPronePayload(
  unitId: string,
  unit: MovementUnit,
): IMovementDeclaredPayload {
  const mpCost = getGoProneMpCost(unit);

  return {
    unitId,
    from: unit.position,
    to: unit.position,
    facing: unit.facing as Facing,
    movementType: MovementType.Stationary,
    path: [unit.position],
    mpUsed: mpCost,
    heatGenerated: 0,
    hexesMoved: 0,
    straightHexes: 0,
    turningMpCost: mpCost,
    netDisplacement: 0,
    steps: [
      {
        kind: 'goProne',
        index: 0,
        at: { q: unit.position.q, r: unit.position.r },
        mpCost,
      },
    ],
  };
}

function emitInvalidMovementEvent(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  unitId: string;
  unit: MovementUnit;
  payload: MovementCommandPayload;
  error?: string;
  mpCost: number;
  heatGenerated: number;
}): void {
  options.events.push(
    createMovementInvalidEvent({
      gameId: options.gameId,
      sequence: options.events.length,
      turn: options.currentState.turn,
      unitId: options.unitId,
      from: options.unit.position,
      to: options.payload.to,
      facing: options.payload.facing as Facing,
      movementType: options.payload.movementType,
      reason: movementInvalidReasonFromValidation(options.error),
      details: options.error,
      mpCost: options.mpCost,
      heatGenerated: options.heatGenerated,
    }),
  );
}
