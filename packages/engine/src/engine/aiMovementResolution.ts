import type { IMovementEvent } from '@/simulation/ai/AIPlayerEvents';
import type {
  IGameSession,
  IMovementDeclaredPayload,
  IUnitGameState,
} from '@/types/gameplay/GameSessionInterfaces';
import type {
  Facing,
  IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { getHeatMovementPenalty } from '@/constants/heat';
import { shouldClearRotaryJams } from '@/simulation/ai/AIUnitOrders';
import { canAttemptRunnerStandUp } from '@/simulation/runner/phases/movementStandUp';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';
import { MovementType } from '@/types/gameplay/HexGridInterfaces';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { createGoProneMovementDeclaredEvent } from '@/utils/gameplay/gameEvents';
import {
  appendEvent,
  attemptStandUp,
  declareMovement,
  lockMovement,
} from '@/utils/gameplay/gameSession';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';
import {
  canUnitGoProne,
  getGoProneMpCost,
} from '@/utils/gameplay/gameSessionProne';
import { createD6Roller } from '@/utils/gameplay/gameSessionPSRResolution';
import { hexEquals } from '@/utils/gameplay/hexMath';
import { getHeatAdjustedMovementCapability } from '@/utils/gameplay/movement/calculations';
import { hexesEnteredAlongPath } from '@/utils/gameplay/movement/eventPath';
import { getHullDownExitCost } from '@/utils/gameplay/movement/hullDownExit';
import { calculateMovementHeat } from '@/utils/gameplay/movement/modifiers';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { getStandingCost } from '@/utils/gameplay/movement/validation';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { giveUnitOrder } from '@/utils/gameplay/unitOrders';
import { entryAt } from '@/utils/indexed';

import {
  chooseAIMovement,
  declaredAIMovementPath,
  declaredAIMovementReserveOptions,
  planAuthoritativeAIMovement,
  type IAIMovementTurn,
} from './aiMovementPlanning';
import { chooseAIShakeOffOrder, executeAIShakeOff } from './aiShakeOffSwarm';
import {
  diceRollerForResolvers,
  missingDiceRoller,
} from './InteractiveSession.resolvers';

function isGoProneMovementPayload(
  payload: IMovementDeclaredPayload | undefined,
): boolean {
  return payload?.steps?.some((step) => step.kind === 'goProne') ?? false;
}

function canAttemptAIStandUp(
  session: IGameSession,
  unitId: string,
  unit: IUnitGameState,
  capability: IMovementCapability,
): boolean {
  const sessionUnit = session.units.find((entry) => entry.id === unitId);
  const standUnit: IUnitGameState = {
    ...unit,
    ...(unit.piloting === undefined && sessionUnit?.piloting !== undefined
      ? { piloting: sessionUnit.piloting }
      : {}),
    ...(unit.unitType === undefined && sessionUnit?.unitType !== undefined
      ? { unitType: sessionUnit.unitType }
      : {}),
  };
  return canAttemptRunnerStandUp({
    unit: standUnit,
    capability,
    validationHeat: unit.heat,
    optionalRules: session.config.optionalRules,
  });
}

function inPlaceStandUpPlan(
  unit: IUnitGameState,
  capability: IMovementCapability,
): {
  readonly movementType: MovementType;
  readonly standingCost: number;
} {
  const runtimeCapability =
    resolveRuntimeMovementCapability(unit, capability) ?? capability;
  const effectiveCapability =
    unit.heat > 0
      ? getHeatAdjustedMovementCapability(runtimeCapability, unit.heat)
      : runtimeCapability;
  const standingCost = getStandingCost(effectiveCapability, 'normal');
  // MegaMek 48fcb2f64 `MoveStep.java:2680-2685`: 1-MP Mek uses MOVE_RUN for
  // GET_UP; Walk-1/Run-2 paying 2 MP exceeds Walk MP and also uses Run.
  const movementType =
    effectiveCapability.runMP === 1 || effectiveCapability.walkMP < standingCost
      ? MovementType.Run
      : MovementType.Walk;
  return { movementType, standingCost };
}

function standUpHeat(
  movementType: MovementType,
  capability: IMovementCapability,
): number {
  return calculateMovementHeat(movementType, 0, {
    movementMode: capability.movementMode,
    movementHeatProfile: capability.movementHeatProfile,
    partialWingJumpBonus: capability.partialWingJumpBonus,
  });
}

function executeProneAIMovement(
  input: IExecuteAuthoritativeAIMovementInput & {
    readonly moveEvent: IMovementEvent | null;
  },
): IGameSession {
  const { grid, unitId, unit, capability, moveEvent, d6Roller } = input;
  let session = input.session;

  if (!canAttemptAIStandUp(session, unitId, unit, capability)) {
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
  ): IGameSession =>
    lockMovement(
      declareMovement(
        attempted,
        unitId,
        unit.position,
        unit.position,
        unit.facing,
        movementType,
        mpUsed,
        standUpHeat(
          standUpSucceeded ? movementType : MovementType.Walk,
          capability,
        ),
        [unit.position],
        {
          standUpAttempt: true,
          standUpSucceeded,
          standUpMode: 'normal',
          hexesMoved: 0,
          ...reserveOptions,
        },
      ),
      unitId,
    );

  if (moveEvent) {
    if (moveEvent.payload.movementType === MovementType.Stationary) {
      return lockMovement(session, unitId);
    }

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

    if (!standUpSucceeded) return session;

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
    session = appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId,
      fromFacing: unit.facing,
      capability,
      d6Roller: input.d6Roller ?? missingDiceRoller,
      checkRoller: createD6Roller(
        diceRollerFromD6(input.d6Roller ?? missingDiceRoller),
      ),
    });
    return lockMovement(session, unitId);
  }

  // Stationary / 0-remaining-MP / boxed-in prone unit: attempt in-place GET_UP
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

  return standUpSucceeded
    ? commitStandUpInPlace(session, movementType, standingCost, true)
    : session;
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
  const raw = input.movementByUnit?.get(unitId) ?? input.capability;
  return {
    session,
    retry: () =>
      next.destroyed
        ? session
        : executeAuthoritativeAIMovement({
            ...input,
            session,
            unit: next,
            capability: resolveRuntimeMovementCapability(next, raw) ?? raw,
          }),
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
  if (shouldClearRotaryJams(unit, input.weaponsByUnit.get(unitId) ?? [])) {
    const cleared = giveUnitOrder(input.session, unitId, 'clear-jam');
    // The unit still moves, at a walk at most.
    if (cleared !== input.session) {
      const next = entryAt(cleared.currentState.units, unitId);
      const raw = input.movementByUnit?.get(unitId) ?? capability;
      return executeAuthoritativeAIMovement({
        ...input,
        session: cleared,
        unit: next,
        capability: resolveRuntimeMovementCapability(next, raw) ?? raw,
      });
    }
  }
  const moveEvent = chooseAIMovement(input);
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

  const shakeOff = chooseAIShakeOffOrder(input, moveEvent);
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
    session = appendInteractiveMovementTerrainEffects(session, {
      grid,
      unitId,
      fromFacing: unit.facing,
      capability,
      d6Roller: input.d6Roller ?? missingDiceRoller,
      checkRoller: createD6Roller(
        diceRollerFromD6(input.d6Roller ?? missingDiceRoller),
      ),
    });
  }

  return lockMovement(session, unitId);
}
