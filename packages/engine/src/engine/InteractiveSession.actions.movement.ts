import type { ICargoOrder } from '@/types/gameplay/CargoOrder';
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IRuntimeMovementStateChangedPayload,
  StandUpMode,
} from '@/types/gameplay/GameSessionMovementEvents';
import type { D6Roller, DiceRoller } from '@/utils/gameplay/diceTypes';
import type { CommittedMovementValidationResult } from '@/utils/gameplay/movement/commitValidation';

import { getHeatMovementPenalty } from '@/constants/heat';
import { GameEventType, type IUnitGameState } from '@/types/gameplay';
import {
  type Facing,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { applyAirMekLandingControlPSR } from '@/utils/gameplay/airMekLandingPsr';
import {
  appendShakeOffSwarm,
  shakeOffSwarmMoveBlockedReason,
  shakeOffSwarmMpCost,
} from '@/utils/gameplay/battlearmor/swarmShakeOff';
import { d6RollerFromDice, roll2d6 } from '@/utils/gameplay/diceTypes';
import { createRuntimeMovementStateChangedEvent } from '@/utils/gameplay/gameEvents';
import {
  attemptStandUp,
  declareMovement,
  lockMovement,
  lockMovementUnlessMovingOn,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';
import { createD6Roller } from '@/utils/gameplay/gameSessionPSRResolution';
import { hexEquals } from '@/utils/gameplay/hexMath';
import {
  getMaxMP,
  gridWithUnitOccupants,
  getHullDownEntryCost,
  getHullDownExitCost,
  getStandingCost,
  hasPendingStandaloneStandUp,
  movementDeclarationLockInvalidState,
  resolveRuntimeMovementCapability,
  validateCommittedMovement,
} from '@/utils/gameplay/movement';
import { pendingAltitudeControlMovementCost } from '@/utils/gameplay/movement/altitudeControlAccounting';
import { automaticWigeLandingRuntimePatch } from '@/utils/gameplay/movement/automaticWigeLanding';
import { pendingConversionMovementCost } from '@/utils/gameplay/movement/conversionAccounting';
import { pendingRuntimeMovementOptions } from '@/utils/gameplay/movement/declaredOptions';
import { getGoProneMpCost } from '@/utils/gameplay/movement/hullDownExit';
import { hexesMovedSinceGearChange } from '@/utils/gameplay/movement/mixedMove';
import { moverBeforeProne } from '@/utils/gameplay/movement/postureMove';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { movementAttemptsStandUp } from '@/utils/gameplay/standUpRules';
import {
  appendCargoOrder,
  cargoMovementType,
  cargoMoveRefusal,
  cargoMpCost,
  standsForCargo,
} from '@/utils/gameplay/transport/cargoOrder';

import {
  commitFailedStandUpMovement,
  inPlaceWalkHeat,
} from './InteractiveSession.actions.failedStand';
import { lockMovementOrFlyOn } from './InteractiveSession.actions.flight';
import {
  appendInteractiveMovementInvalid,
  hullDownEntryInvalidDetails,
} from './InteractiveSession.actions.movementPosture';

export interface IApplyMovementInput {
  readonly session: IGameSession;
  readonly grid: IHexGrid;
  readonly movementByUnit: ReadonlyMap<string, IMovementCapability>;
  readonly unitId: string;
  readonly to: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  /** Optional pre-computed path; built from the grid when omitted. */
  readonly path?: readonly IHexCoordinate[];
  /** The unit walks backwards to `to`. */
  readonly backward?: boolean;
  /** Path indexes entered backwards, for a move that mixes the two. */
  readonly backwardHexes?: readonly number[];
  /** The driver of a swarmed vehicle shakes the squad off with this move. */
  readonly shakeOffSwarm?: boolean;
  /** Infantry that gets on or off the vehicle where the move ends. */
  readonly cargo?: ICargoOrder;
  /** Optional authoritative roller for stand-up PSR resolution. */
  readonly diceRoller?: DiceRoller;
  /** Normal GET_UP or TacOps CAREFUL_STAND for prone stand-up attempts. */
  readonly standUpMode?: StandUpMode;
  /** A prone unit turns in its hex and does not get up. */
  readonly stayProne?: boolean;
  /** MegaMek HULL_DOWN posture transition for standing Mek-style units. */
  readonly hullDownEntryAttempt?: boolean;
  /** MegaMek GO_PRONE posture transition from hull-down to prone. */
  readonly goProneAttempt?: boolean;
}

/** What an order says beyond its destination, facing, mode and path. */
export type IApplyMovementOrder = Pick<
  IApplyMovementInput,
  | 'backward'
  | 'backwardHexes'
  | 'shakeOffSwarm'
  | 'cargo'
  | 'stayProne'
  | 'hullDownEntryAttempt'
  | 'goProneAttempt'
>;

/** An order given without a drive, which even an immobilized vehicle may. */
function standingOrderValidation(
  unit: IUnitGameState,
): CommittedMovementValidationResult {
  const locked = movementDeclarationLockInvalidState(unit.lockState);
  return locked
    ? { valid: false, ...locked }
    : { valid: true, mpCost: 0, heatGenerated: 0, path: [unit.position] };
}

/**
 * Declare and lock a unit's movement for the current Movement phase.
 * Returns the unchanged session when the unit id is unknown (callers
 * treat a missing unit as a no-op). When no explicit path is given the
 * event path is rebuilt from the grid so movement costs stay in
 * lockstep with the pathfinder.
 */
export function applyInteractiveSessionMovement(
  order: IApplyMovementInput,
): IGameSession {
  const unit = order.session.currentState.units[order.unitId];
  if (!unit) return order.session;
  const input = order.cargo
    ? { ...order, movementType: cargoMovementType(order, unit) }
    : order;

  const from = unit.position;
  if (isInFlight(unit)) {
    if (input.movementType === MovementType.Stationary)
      return lockMovementOrFlyOn(
        input.session,
        input.unitId,
        input.grid,
        d6RollerFromDice(input.diceRoller ?? roll2d6),
      );
    return appendInteractiveMovementInvalid({
      session: input.session,
      unitId: input.unitId,
      from,
      to: input.to,
      facing: input.facing,
      movementType: input.movementType,
      reason: 'NoLegalPath',
      details: 'An aircraft in the air moves by flight orders',
      mpCost: 0,
      heatGenerated: 0,
    });
  }
  const pendingConversion = pendingConversionMovementCost(unit);
  const pendingAltitudeControl = pendingAltitudeControlMovementCost(unit);
  const gridWithOccupants = gridWithUnitOccupants(
    input.grid,
    input.session.currentState.units,
    unit,
    input.movementByUnit,
    input.session.currentState,
  );
  const rawMovementCapability = input.movementByUnit.get(input.unitId);
  const movementCapability = rawMovementCapability
    ? (resolveRuntimeMovementCapability(unit, rawMovementCapability) ??
      rawMovementCapability)
    : undefined;
  const hasJustStood = hasPendingStandaloneStandUp(input.session, input.unitId);
  const validation = standsForCargo(input, unit)
    ? standingOrderValidation(unit)
    : validateCommittedMovement({
        grid: gridWithOccupants,
        unit,
        to: input.to,
        facing: input.facing,
        movementType: input.movementType,
        capability: movementCapability,
        path: input.path,
        backward: input.backward,
        backwardHexes: input.backwardHexes,
        standUpMode: input.standUpMode,
        stayProne: input.stayProne,
        hullDownEntryAttempt: input.hullDownEntryAttempt,
        goProneAttempt: input.goProneAttempt,
        hasJustStood,
        environmentalConditions: input.session.config.environmentalConditions,
        optionalRules: input.session.config.optionalRules,
      });

  if (!validation.valid) {
    return appendInteractiveMovementInvalid({
      session: input.session,
      unitId: input.unitId,
      from,
      to: input.to,
      facing: input.facing,
      movementType: input.movementType,
      reason: validation.reason,
      details: validation.details,
      mpCost: validation.mpCost,
      heatGenerated: validation.heatGenerated,
    });
  }

  // Holding after a fall ends the move and keeps what the turn already did.
  if (
    unit.movingOnAfterFall &&
    input.movementType === MovementType.Stationary &&
    !input.hullDownEntryAttempt &&
    !input.goProneAttempt
  ) {
    return lockMovement(input.session, input.unitId);
  }

  let shakeOffMp = 0;
  if (input.shakeOffSwarm) {
    const reason = shakeOffSwarmMoveBlockedReason(
      unit,
      movementCapability,
      input.movementType,
      validation.mpCost,
    );
    if (reason || !movementCapability) {
      return appendInteractiveMovementInvalid({
        session: input.session,
        unitId: input.unitId,
        from,
        to: input.to,
        facing: input.facing,
        movementType: input.movementType,
        reason: 'InvalidDestination',
        details: reason ?? undefined,
        mpCost: validation.mpCost,
        heatGenerated: validation.heatGenerated,
      });
    }
    shakeOffMp = shakeOffSwarmMpCost(unit, movementCapability);
  }

  if (input.cargo) {
    const details = cargoMoveRefusal(
      input,
      input.cargo,
      validation.mpCost + shakeOffMp,
    );
    if (details) {
      return appendInteractiveMovementInvalid({
        session: input.session,
        unitId: input.unitId,
        from,
        to: input.to,
        facing: input.facing,
        movementType: input.movementType,
        reason: 'InvalidDestination',
        details,
        mpCost: validation.mpCost,
        heatGenerated: validation.heatGenerated,
      });
    }
  }
  const mpUsed = validation.mpCost + shakeOffMp + cargoMpCost(input.cargo);

  // A 'Mech that goes somewhere or turns first is recorded as a move below.
  const turns = input.facing !== unit.facing;
  const movesFirst = !hexEquals(from, input.to) || turns;
  const evades = input.movementType === MovementType.Evade;
  if (input.hullDownEntryAttempt === true) {
    const invalidHullDownEntryDetails = hullDownEntryInvalidDetails({
      // By the end of a move the 'Mech is on its feet.
      unit: movesFirst ? { ...unit, prone: false } : unit,
      movementCapability,
      movesFirst,
      movementType: input.movementType,
      optionalRules: input.session.config.optionalRules,
    });
    const priorStandingCost =
      !movesFirst && hasJustStood && movementCapability
        ? getStandingCost(movementCapability, 'normal')
        : 0;
    const hullDownEntryCost = movementCapability
      ? getHullDownEntryCost(unit, movementCapability) + priorStandingCost
      : 0;
    const allowedMp = movementCapability
      ? getMaxMP(
          movementCapability,
          evades ? MovementType.Evade : MovementType.Walk,
          getHeatMovementPenalty(unit.heat),
        )
      : 0;
    const combinedHullDownInvalidDetails =
      invalidHullDownEntryDetails ??
      (priorStandingCost > 0 && allowedMp < hullDownEntryCost
        ? `Needs ${hullDownEntryCost} MP to stand and enter hull-down`
        : null);
    if (combinedHullDownInvalidDetails) {
      return appendInteractiveMovementInvalid({
        session: input.session,
        unitId: input.unitId,
        from,
        to: input.to,
        facing: input.facing,
        movementType: input.movementType,
        reason:
          invalidHullDownEntryDetails === null
            ? 'InsufficientMP'
            : 'InvalidDestination',
        details: combinedHullDownInvalidDetails,
        mpCost: movesFirst ? validation.mpCost : hullDownEntryCost,
        heatGenerated: 0,
      });
    }

    if (!movesFirst) {
      let session = input.session;
      session = declareMovement(
        session,
        input.unitId,
        from,
        from,
        unit.facing,
        evades ? MovementType.Evade : MovementType.Walk,
        hullDownEntryCost,
        evades ? validation.heatGenerated : inPlaceWalkHeat(movementCapability),
        [from],
        { hullDownEntryAttempt: true },
      );
      // Evading is running, and a hull-down 'Mech can fall.
      if (evades) {
        session = appendInteractiveMovementTerrainEffects(session, {
          grid: input.grid,
          unitId: input.unitId,
          fromFacing: unit.facing,
          capability: movementCapability,
          d6Roller: d6RollerFromDice(input.diceRoller ?? roll2d6),
          checkRoller: createD6Roller(input.diceRoller ?? roll2d6),
        });
      }
      session = lockMovement(session, input.unitId);
      return session;
    }
  }

  // The commit check has refused a drop the unit may not make. From hull down
  // it is recorded where the unit lies.
  if (input.goProneAttempt === true && unit.hullDown) {
    // A turn or Evade is recorded as a move below.
    if (!turns && !evades) {
      let session = input.session;
      session = declareMovement(
        session,
        input.unitId,
        from,
        from,
        unit.facing,
        MovementType.Stationary,
        0,
        0,
        [from],
        { goProneAttempt: true },
      );
      session = lockMovement(session, input.unitId);
      return session;
    }
  }

  const standUpAttempt =
    movementCapability !== undefined &&
    movementAttemptsStandUp(unit, input.movementType, input.stayProne);
  const hullDownExitAttempt =
    !input.stayProne &&
    movementCapability !== undefined &&
    getHullDownExitCost(
      moverBeforeProne(unit, input.goProneAttempt),
      movementCapability,
      input.movementType,
    ) > 0;

  const boosted = appendMovementBoosterChecks(
    input.session,
    {
      unit,
      capability: movementCapability,
      movementType: input.movementType,
      mpUsed,
      heatPenalty: getHeatMovementPenalty(unit.heat),
      optionalRules: input.session.config.optionalRules,
    },
    () => d6RollerFromDice(input.diceRoller ?? roll2d6),
  );
  if (!boosted.mayMove) return boosted.session;

  let session = boosted.session;
  let standUpSucceeded: boolean | undefined;
  const standUpMode = input.standUpMode ?? 'normal';
  if (standUpAttempt) {
    const beforeStandEventCount = session.events.length;
    session = attemptStandUp(
      session,
      input.unitId,
      input.diceRoller,
      standUpMode,
      movementCapability,
      input.grid,
      (attempted) =>
        commitFailedStandUpMovement({
          session: attempted,
          unitId: input.unitId,
          from,
          facing: unit.facing,
          movementCapability,
          standUpMode,
          pendingConversion,
          pendingAltitudeControl,
        }),
      input.movementType,
    );
    standUpSucceeded = session.events
      .slice(beforeStandEventCount)
      .some((event) => event.type === GameEventType.UnitStood);

    // A fall that leaves the unit unable to go on ends its move.
    if (!standUpSucceeded) {
      return lockMovementUnlessMovingOn(
        session,
        input.unitId,
        rawMovementCapability,
      );
    }
  }

  session = declareMovement(
    session,
    input.unitId,
    from,
    input.to,
    input.facing,
    input.movementType,
    mpUsed,
    validation.heatGenerated,
    validation.path,
    {
      movementByUnit: input.movementByUnit,
      grid: input.grid,
      backward: input.backward || validation.backward,
      backwardHexes: validation.backwardHexes,
      shakeOffSwarm: input.shakeOffSwarm,
      stayProne: input.stayProne,
      hullDownEntryAttempt: input.hullDownEntryAttempt,
      goProneAttempt: input.goProneAttempt,
      goProneMpCost: getGoProneMpCost(unit),
      standUpAttempt,
      standUpSucceeded,
      standUpMode,
      hullDownExitAttempt,
      ...pendingRuntimeMovementOptions(
        pendingConversion,
        pendingAltitudeControl,
      ),
      hexesMoved: hexesMovedSinceGearChange(
        validation.path,
        validation.backwardHexes,
      ),
    },
  );
  session = appendInteractiveMovementTerrainEffects(session, {
    grid: input.grid,
    unitId: input.unitId,
    fromFacing: unit.facing,
    capability: movementCapability,
    d6Roller: d6RollerFromDice(input.diceRoller ?? roll2d6),
    checkRoller: createD6Roller(input.diceRoller ?? roll2d6),
  });
  const automaticLandingPatch = automaticWigeLandingRuntimePatch(
    unit,
    input.movementType,
    validation.path,
    input.to,
    { movementMode: movementCapability?.movementMode },
  );
  if (automaticLandingPatch) {
    session = appendEvent(
      session,
      createRuntimeMovementStateChangedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        input.unitId,
        automaticLandingPatch,
      ),
    );
  }
  if (input.shakeOffSwarm) {
    const squadId = unit.swarmedByUnitId ?? '';
    const squad = input.session.currentState.units[squadId]?.combatState;
    session = appendShakeOffSwarm(session, {
      unitId: input.unitId,
      grid: input.grid,
      squadFlies:
        (input.movementByUnit.get(squadId)?.jumpMP ?? 0) > 0 ||
        (squad?.kind === 'squad' && squad.state.motion === 'vtol'),
      d6Roller: d6RollerFromDice(input.diceRoller ?? roll2d6),
    });
  }
  if (input.cargo) session = appendCargoOrder(session, input, input.cargo);
  return lockMovementUnlessMovingOn(
    session,
    input.unitId,
    rawMovementCapability,
  );
}

export interface IApplyRuntimeMovementStateInput {
  readonly session: IGameSession;
  readonly unitId: string;
  readonly patch: Omit<IRuntimeMovementStateChangedPayload, 'unitId'>;
  readonly diceRoller?: D6Roller;
  readonly tonnageByUnit?: ReadonlyMap<string, number>;
}

export function applyInteractiveSessionRuntimeMovementState(
  input: IApplyRuntimeMovementStateInput,
): IGameSession {
  if (!input.session.currentState.units[input.unitId]) {
    return input.session;
  }

  const session = appendEvent(
    input.session,
    createRuntimeMovementStateChangedEvent(
      input.session.id,
      input.session.events.length,
      input.session.currentState.turn,
      input.unitId,
      input.patch,
    ),
  );
  return applyAirMekLandingControlPSR(
    session,
    input.unitId,
    input.patch,
    input.diceRoller,
    input.tonnageByUnit?.get(input.unitId),
  );
}
