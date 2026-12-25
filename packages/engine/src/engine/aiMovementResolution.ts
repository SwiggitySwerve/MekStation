import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type {
  IGameSession,
  IMovementDeclaredPayload,
} from '@/types/gameplay/GameSessionInterfaces';
import type { Facing } from '@/types/gameplay/HexGridInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { getHeatMovementPenalty } from '@/constants/heat';
import { shouldClearRotaryJams } from '@/simulation/ai/AIUnitOrders';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import { flyAircraft } from '@/utils/gameplay/aerospace/flightAction';
import { isInFlight } from '@/utils/gameplay/aerospace/flightState';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { createGoProneMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  attemptStandUp,
  declareMovement,
  lockMovement,
  lockMovementUnlessMovingOn,
} from '@/utils/gameplay/gameSession';
import { isActivationComplete } from '@/utils/gameplay/gameSessionActivation';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';
import {
  canUnitGoProne,
  getGoProneMpCost,
} from '@/utils/gameplay/gameSessionProne';
import { createD6Roller } from '@/utils/gameplay/gameSessionPSRResolution';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { hexesEnteredAlongPath } from '@/utils/gameplay/movement/eventPath';
import { getHullDownExitCost } from '@/utils/gameplay/movement/hullDownExit';
import { mayStandAfterFall } from '@/utils/gameplay/movement/movingOnAfterFall';
import { gridWithUnitOccupants } from '@/utils/gameplay/movement/occupancy';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import {
  inPlaceStandUpPlan,
  standInPlaceOrder,
} from '@/utils/gameplay/movement/standInPlace';
import { getStandingCost } from '@/utils/gameplay/movement/validation';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { giveUnitOrder } from '@/utils/gameplay/unitOrders';
import { entryAt } from '@/utils/indexed';

import { chooseAIFlight } from './aiFlight';
import {
  chooseAIMovement,
  declaredAIMovementPath,
  declaredAIMovementReserveOptions,
  planAuthoritativeAIMovement,
  type IAIMovementTurn,
} from './aiMovementPlanning';
import { chooseAIShakeOffOrder, executeAIShakeOff } from './aiShakeOffSwarm';
import { canAttemptAIStandUp } from './aiStandUp';
import { lockMovementOrFlyOn } from './InteractiveSession.actions.flight';
import {
  diceRollerForResolvers,
  missingDiceRoller,
} from './InteractiveSession.resolvers';

function isGoProneMovementPayload(
  payload: IMovementDeclaredPayload | undefined,
): boolean {
  return payload?.steps?.some((step) => step.kind === 'goProne') ?? false;
}

function executeProneAIMovement(
  input: IExecuteAuthoritativeAIMovementInput & {
    readonly moveEvent: IMovementEvent | null;
  },
): IGameSession {
  const { grid, unitId, unit, capability, moveEvent, d6Roller } = input;
  let session = input.session;

  // After a fall the MP left may only pay for a turn, which the computer
  // does not give: it ends the move.
  if (
    !canAttemptAIStandUp(session, unitId, unit, capability) ||
    (unit.movingOnAfterFall && !mayStandAfterFall(unit, capability))
  ) {
    return lockMovement(session, unitId);
  }

  const diceRoller = diceRollerForResolvers(d6Roller);
  const reserveOptions = declaredAIMovementReserveOptions(unit);

  /** Record a stand-up attempt that enters no hex, and end the unit's move. */
  const commitStandUpInPlace = (
    attempted: IGameSession,
    movementType: MovementType,
    mpUsed: number,
    standUpSucceeded: boolean,
  ): IGameSession => {
    const order = standInPlaceOrder(
      unit,
      capability,
      { movementType, mpUsed },
      standUpSucceeded,
    );
    const declared = declareMovement(
      attempted,
      unitId,
      unit.position,
      unit.position,
      unit.facing,
      order.movementType,
      order.mpUsed,
      order.heatGenerated,
      [unit.position],
      order.options,
    );
    // The computer only goes on to stand: with too little MP for that, its
    // move ends here.
    const after = entryAt(declared.currentState.units, unitId);
    return lockMovementUnlessMovingOn(
      declared,
      unitId,
      mayStandAfterFall(after, capability) ? capability : null,
    );
  };

  // An order the rules forbid is not obeyed. After a fall the unit at least
  // stands, so a hidden unit in the way does not keep it down.
  const validation =
    moveEvent && moveEvent.payload.movementType !== MovementType.Stationary
      ? planAuthoritativeAIMovement({
          session,
          grid,
          unitId,
          unit,
          moveEvent,
          capability,
        })
      : null;
  if (moveEvent && !validation?.valid && !unit.movingOnAfterFall) {
    return lockMovement(session, unitId);
  }
  if (moveEvent && validation?.valid) {
    const boosted = rollAIBoosterChecks(input, {
      movementType: moveEvent.payload.movementType,
      mpUsed: validation.mpCost,
    });
    if (boosted.retry) return boosted.retry();
    session = boosted.session;

    const beforeStandEventCount = session.events.length;
    session = attemptStandUp(
      session,
      unitId,
      diceRoller,
      'normal',
      capability,
      grid,
      (attempted) =>
        commitStandUpInPlace(
          attempted,
          moveEvent.payload.movementType,
          getStandingCost(capability, 'normal'),
          false,
        ),
    );
    const standUpSucceeded = session.events
      .slice(beforeStandEventCount)
      .some((event) => event.type === GameEventType.UnitStood);

    // A failed stand is a fall: with MP left the computer tries again.
    if (!standUpSucceeded) return endOrder({ ...input, session });

    const eventPath = declaredAIMovementPath(
      { ...input, moveEvent },
      validation,
    );
    session = declareMovement(
      session,
      unitId,
      unit.position,
      moveEvent.payload.to,
      moveEvent.payload.facing as Facing,
      moveEvent.payload.movementType,
      validation.mpCost,
      validation.heatGenerated,
      eventPath,
      {
        movementByUnit: input.movementByUnit,
        grid,
        backward: moveEvent.payload.backward,
        standUpAttempt: true,
        standUpSucceeded: true,
        standUpMode: 'normal',
        hexesMoved: hexesEnteredAlongPath(eventPath),
        ...reserveOptions,
      },
    );
    session = appendAITerrainEffects(session, input);
    return endOrder({ ...input, session });
  }

  // No move, or none the board allows: attempt in-place GET_UP
  // (MegaMek 48fcb2f64 `MoveStep.java:2680-2685,3104-3114`).
  const { movementType, standingCost } = inPlaceStandUpPlan(unit, capability);
  const beforeStandEventCount = session.events.length;
  session = attemptStandUp(
    session,
    unitId,
    diceRoller,
    'normal',
    capability,
    grid,
    (attempted) =>
      commitStandUpInPlace(attempted, movementType, standingCost, false),
  );
  const standUpSucceeded = session.events
    .slice(beforeStandEventCount)
    .some((event) => event.type === GameEventType.UnitStood);

  if (standUpSucceeded) {
    return commitStandUpInPlace(session, movementType, standingCost, true);
  }
  return endOrder({ ...input, session });
}

/** Apply the terrain effects of the input unit's just-declared move. */
function appendAITerrainEffects(
  session: IGameSession,
  input: IExecuteAuthoritativeAIMovementInput,
): IGameSession {
  const { grid, unitId, unit, capability } = input;
  const d6Roller = input.d6Roller ?? missingDiceRoller;
  return appendInteractiveMovementTerrainEffects(session, {
    grid,
    unitId,
    fromFacing: unit.facing,
    capability,
    d6Roller,
    checkRoller: createD6Roller(diceRollerFromD6(d6Roller)),
  });
}

/** The next order of the same unit, from where and how the last one left it. */
function orderAgain(
  input: IExecuteAuthoritativeAIMovementInput,
  session: IGameSession,
): IGameSession {
  const { capability, movementByUnit, unitId } = input;
  const unit = entryAt(session.currentState.units, unitId);
  const raw = movementByUnit?.get(unitId) ?? capability;
  return executeAuthoritativeAIMovement({
    ...input,
    session,
    unit,
    grid: gridWithUnitOccupants(
      input.grid,
      session.currentState.units,
      unit,
      movementByUnit,
      session.currentState,
    ),
    capability: resolveRuntimeMovementCapability(unit, raw) ?? raw,
  });
}

/** End the unit's move, or give its next order when it may move on. */
function endOrder(input: IExecuteAuthoritativeAIMovementInput): IGameSession {
  const { unitId, capability } = input;
  const session = lockMovementUnlessMovingOn(input.session, unitId, capability);
  const unit = entryAt(session.currentState.units, unitId);
  return isActivationComplete(unit) ? session : orderAgain(input, session);
}

/**
 * Roll the booster checks of an accepted AI move. After a failure the unit has
 * not moved; `retry` is its next attempt, with whatever MP it has left.
 */
function rollAIBoosterChecks(
  input: IExecuteAuthoritativeAIMovementInput,
  move: { readonly movementType: MovementType; readonly mpUsed: number },
): { readonly session: IGameSession; readonly retry?: () => IGameSession } {
  const { unit, unitId } = input;
  const { session, mayMove } = appendMovementBoosterChecks(
    input.session,
    {
      unit,
      capability: input.capability,
      ...move,
      heatPenalty: getHeatMovementPenalty(unit.heat),
      optionalRules: input.session.config.optionalRules,
    },
    () => input.d6Roller,
  );
  if (mayMove) return { session };
  const next = entryAt(session.currentState.units, unitId);
  return {
    session,
    retry: () => (next.destroyed ? session : orderAgain(input, session)),
  };
}

export interface IExecuteAuthoritativeAIMovementInput extends IAIMovementTurn {
  readonly handleGoProne?: boolean;
  readonly d6Roller?: D6Roller;
}

/**
 * Single shared executor for authoritative AI movement commitment across
 * `GameEngine.phases.ts` and `InteractiveSession.ai.ts`:
 * - Routes still-prone units through `attemptStandUp` PSR + `UnitStood`
 *   (including in-place stand-up when `BotPlayer` has 0 remaining MP, and
 *   failed stand-up staying prone in place).
 * - Validates hull-down exits and ground moves with single MP reservation and
 *   free initial turns via `planAuthoritativeAIMovement`.
 * - Stamps `hullDownExitAttempt: true` on non-stationary hull-down exits (both
 *   Mek `GET_UP` exits and Tank/vehicle-mode QuadVee drive-outs per MegaMek
 *   `48fcb2f64` `MoveStep.java:888-891,2441-2446,3180-3182`).
 */
export function executeAuthoritativeAIMovement(
  input: IExecuteAuthoritativeAIMovementInput,
): IGameSession {
  const { grid, unitId, unit, capability } = input;
  if (isInFlight(unit)) {
    const orders = chooseAIFlight(input.session, unitId, grid);
    const flown = orders && flyAircraft(input.session, unitId, orders, grid);
    return lockMovementOrFlyOn(
      flown?.ok ? flown.log : input.session,
      unitId,
      grid,
    );
  }
  if (shouldClearRotaryJams(unit, input.weaponsByUnit.get(unitId) ?? [])) {
    const cleared = giveUnitOrder(input.session, unitId, 'clear-jam');
    // The unit still moves, at a walk at most.
    if (cleared !== input.session) return orderAgain(input, cleared);
  }
  // After a fall, a mine or a sideslip it picks a move like any other, with
  // the MP it has left (MegaMek BotClient.java:883-886, Princess.java:4005).
  // A prone unit stands up first, and goes on (MovePath.java:1688-1701).
  const moveEvent = chooseAIMovement(input);
  if (unit.movingOnAfterFall && !unit.prone && !moveEvent) {
    return lockMovement(input.session, unitId);
  }
  let session = input.session;

  if (
    moveEvent &&
    input.handleGoProne === true &&
    isGoProneMovementPayload(moveEvent.payload)
  ) {
    if (canUnitGoProne(unit)) {
      session = appendEvent(
        session,
        createGoProneMovementDeclaredEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          unitId,
          unit.position,
          unit.facing,
          getGoProneMpCost(unit),
        ),
      );
    }
    return lockMovement(session, unitId);
  }

  if (unit.prone === true) {
    return executeProneAIMovement({ ...input, moveEvent });
  }

  const shakeOff = unit.movingOnAfterFall
    ? null
    : chooseAIShakeOffOrder(input, moveEvent);
  if (shakeOff)
    return executeAIShakeOff(
      input,
      shakeOff,
      diceRollerForResolvers(input.d6Roller),
    );

  if (moveEvent) {
    const validation = planAuthoritativeAIMovement({
      session,
      grid,
      unitId,
      unit,
      moveEvent,
      capability,
    });
    if (!validation.valid) {
      return lockMovement(session, unitId);
    }
    const boosted = rollAIBoosterChecks(input, {
      movementType: moveEvent.payload.movementType,
      mpUsed: validation.mpCost,
    });
    if (boosted.retry) return boosted.retry();
    session = boosted.session;

    // Record the route validation charged for; jumps and turns in place
    // have none and keep the event-path builder.
    const eventPath = declaredAIMovementPath(
      { ...input, moveEvent },
      validation,
    );
    const hullDownExitCost = getHullDownExitCost(
      unit,
      capability,
      moveEvent.payload.movementType,
    );
    const hullDownExitAttempt =
      hullDownExitCost > 0 ||
      (unit.hullDown === true &&
        moveEvent.payload.movementType !== MovementType.Stationary &&
        !hexEquals(unit.position, moveEvent.payload.to));
    session = declareMovement(
      session,
      unitId,
      unit.position,
      moveEvent.payload.to,
      moveEvent.payload.facing as Facing,
      moveEvent.payload.movementType,
      validation.mpCost,
      validation.heatGenerated,
      eventPath,
      {
        movementByUnit: input.movementByUnit,
        grid,
        backward: moveEvent.payload.backward,
        hexesMoved: hexesEnteredAlongPath(eventPath),
        ...(hullDownExitAttempt ? { hullDownExitAttempt: true } : {}),
        ...declaredAIMovementReserveOptions(unit),
      },
    );
    session = appendAITerrainEffects(session, input);
  }

  return endOrder({ ...input, session });
}
