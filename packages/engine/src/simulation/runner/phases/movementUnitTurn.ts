import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { getHeatMovementPenalty } from '@/constants/heat';
import { chooseAIBombs } from '@/engine/aiBombing';
import { sparedBy } from '@/engine/aiHonor';
import {
  chooseAIShakeOffOrder,
  type IAIShakeOffOrder,
} from '@/engine/aiShakeOffSwarm';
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
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { chooseTakeOff } from '@/utils/gameplay/aerospace/takeOff';
import { swarmHostId } from '@/utils/gameplay/battlearmor/swarm';
import { shakeOffSwarmMpCost } from '@/utils/gameplay/battlearmor/swarmShakeOff';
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
import { applyRunnerCombatLog, runnerCombatLog } from './runnerUnitFall';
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
  const bombs = chooseAIBombs({ currentState }, unit);
  const before = { id: gameId, currentState, events };
  if (isInFlight(unit) || chooseTakeOff(before, unit, options.grid, bombs)) {
    const enemies = Object.values(currentState.units).filter(
      ({ id, side }) => side !== unit?.side && !spared.has(id),
    );
    return applyRunnerCombatLog(currentState, options, unitId, (log) =>
      flyByComputer(log, unitId, enemies, options, bombs).events.slice(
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
  const aiUnit = toAIUnitState(unit, weaponsByUnit?.get(unitId));
  const opening = recordedOpening(events);
  const planned = requestAIMovement(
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

  if (planned && isGoProneMovementPayload(planned.payload)) {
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
    (planned?.payload.staysDown ||
      !canAttemptRunnerStandUp({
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

  const shakeOff =
    unit.movingOnAfterFall || unit.swarmedByUnitId === undefined
      ? null
      : chooseAIShakeOffOrder(
          {
            session: runnerCombatLog(currentState, options),
            grid,
            unitId,
            unit,
            capability: capabilityContext.capability,
          },
          planned,
        );
  const payload = shakeOff
    ? shakeOffPayload(unit, shakeOff, planned)
    : planned?.payload;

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
  if (!payload) {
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
    payload,
    validationCapability,
    validationHeat: capabilityContext.validationHeat,
    environmentalConditions,
    optionalRules,
  });

  if (
    unit.prone &&
    (!validation.valid || payload.movementType === MovementType.Stationary)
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
      payload,
      error: validation.error,
      mpCost: validation.mpCost,
      heatGenerated: validation.heatGenerated,
    });
    return currentState;
  }

  const mpCost =
    validation.mpCost +
    (shakeOff ? shakeOffSwarmMpCost(unit, capabilityContext.capability) : 0);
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
          movementType: payload.movementType,
          mpUsed: mpCost,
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
    payload,
    validationCapability,
    mpCost,
    heatGenerated: validation.heatGenerated,
    path: shakeOff?.path ?? validation.path,
    pathPlanned: true,
    ...(shakeOff ? { shakeOffSwarm: true } : {}),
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
  return shakeOff
    ? endRunnerMovingOn(
        shakeOffRunnerSwarm(
          moved,
          { ...options, grid },
          unitId,
          d6Roller,
          movementCapabilitiesByUnit,
        ),
        unitId,
      )
    : endOrder(moved);
}

/** The move that carries a shake-off, declared at flank speed. */
function shakeOffPayload(
  unit: MovementUnit,
  { to, facing, path }: IAIShakeOffOrder,
  planned: IMovementEvent | null,
): MovementCommandPayload {
  return {
    // A drive keeps what else was planned for it; staying put has no plan.
    ...(path ? planned?.payload : {}),
    unitId: unit.id,
    from: unit.position,
    to,
    facing,
    movementType: MovementType.Run,
    mpUsed: 0,
    heatGenerated: 0,
  };
}

function shouldSkipMovementUnit(unit: MovementUnit): boolean {
  return (
    unit.destroyed ||
    unit.hasRetreated ||
    unit.hasEjected ||
    unit.shutdown ||
    !unit.pilotConscious ||
    isHeldByChainWhip(unit) ||
    unit.cameOffHost === true ||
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
