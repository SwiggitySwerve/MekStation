import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { getHeatMovementPenalty } from '@/constants/heat';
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
import { releaseSwarm } from '@/utils/gameplay/battlearmor/swarmState';
import { isHeldByChainWhip } from '@/utils/gameplay/chainWhipHold';
import { createSwarmDismountedEvent } from '@/utils/gameplay/gameEvents/battleArmor';
import { createMovementInvalidEvent } from '@/utils/gameplay/gameEvents/movement';
import {
  canUnitGoProne,
  getGoProneMpCost,
} from '@/utils/gameplay/gameSessionProne';
import { movementInvalidReasonFromValidation } from '@/utils/gameplay/movement/commitValidation';
import { resolveMovementCapabilityWithUnitLegProfile } from '@/utils/gameplay/movement/lateralShift';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { entryAt } from '@/utils/indexed';

import type { IMovementEvent } from '../../ai/AIPlayerEvents';
import type { IWeapon } from '../../ai/types';

import { shouldClearRotaryJams } from '../../ai/AIUnitOrders';
import { requestAIMovement, type IAIPlayer } from '../../ai/IAIPlayer';
import { applyMovementEvent } from '../SimulationRunnerState';
import {
  createMovementCapability,
  toAIUnitState,
} from '../SimulationRunnerSupport';
import {
  commitValidatedMovement,
  planRunnerMovementLeg,
} from './movementCommit';
import {
  canAttemptRunnerStandUp,
  resolveRunnerMovingOn,
  resolveRunnerStandUps,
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
  if (isInFlight(unit)) {
    const enemies = Object.values(currentState.units).filter(
      ({ side }) => side !== unit?.side,
    );
    return applyRunnerCombatLog(currentState, options, unitId, (log) =>
      flyByComputer(log, unitId, enemies, options.grid).events.slice(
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
  const shaken = shakeOffRunnerSwarm(
    currentState,
    { ...options, grid },
    unitId,
    capabilityContext.capability,
    d6Roller,
    movementCapabilitiesByUnit,
  );
  if (shaken) return shaken;
  const aiUnit = toAIUnitState(unit, weaponsByUnit?.get(unitId));
  const moveEvent = requestAIMovement(
    botPlayer,
    aiUnit,
    grid,
    capabilityContext.capability,
    Object.values(currentState.units)
      .filter((other) => other.side !== unit.side)
      .map((other) => toAIUnitState(other, weaponsByUnit?.get(other.id)))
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

  if (unit.prone) {
    const standUpCapability =
      resolveMovementCapabilityWithUnitLegProfile(
        unit,
        capabilityContext.capability,
      ) ?? capabilityContext.capability;
    if (
      !canAttemptRunnerStandUp({
        unit,
        capability: standUpCapability,
        validationHeat: capabilityContext.validationHeat,
        optionalRules,
      })
    ) {
      return currentState;
    }
    return resolveRunnerStandUps(
      {
        currentState,
        events,
        gameId,
        unitId,
        d6Roller,
        grid,
        environmentalConditions,
        optionalRules,
        manifestsByUnit: options.manifestsByUnit,
      },
      standUpCapability,
    );
  }

  if (!moveEvent) return currentState;

  const validationCapability =
    resolveMovementCapabilityWithUnitLegProfile(
      unit,
      capabilityContext.capability,
    ) ?? capabilityContext.capability;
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

  const moved = commitValidatedMovement({
    currentState: boostedState,
    events,
    gameId,
    grid,
    unitId,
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
  return resolveRunnerMovingOn(
    { ...options, currentState: moved, grid },
    validationCapability,
  );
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
  let nextState = applyMovementEvent(currentState, unitId, {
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
  nextState = clearGoProneSwarmers({
    currentState: nextState,
    events,
    gameId,
    hostId: unitId,
  });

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

function clearGoProneSwarmers(options: {
  currentState: IGameState;
  events: IGameEvent[];
  gameId: string;
  hostId: string;
}): IGameState {
  const { currentState, events, gameId, hostId } = options;
  const host = currentState.units[hostId];
  if (host?.unitType !== 'BattleMech') return currentState;

  let units = currentState.units;
  let changed = false;

  for (const [swarmerId, swarmer] of Object.entries(currentState.units)) {
    if (swarmHostId(swarmer) !== hostId) {
      continue;
    }

    units = releaseSwarm(units, swarmerId);
    changed = true;

    events.push(
      createSwarmDismountedEvent(
        gameId,
        events.length,
        currentState.turn,
        GamePhase.Movement,
        swarmerId,
        hostId,
        'go_prone_dislodgement',
        0,
      ),
    );
  }

  return changed ? { ...currentState, units } : currentState;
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
    createMovementInvalidEvent(
      options.gameId,
      options.events.length,
      options.currentState.turn,
      options.unitId,
      options.unit.position,
      options.payload.to,
      options.payload.facing as Facing,
      options.payload.movementType,
      movementInvalidReasonFromValidation(options.error),
      options.error,
      options.mpCost,
      options.heatGenerated,
    ),
  );
}
