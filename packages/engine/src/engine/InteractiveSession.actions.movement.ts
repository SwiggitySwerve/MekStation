import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type {
  IRuntimeMovementStateChangedPayload,
  StandUpMode,
} from '@/types/gameplay/GameSessionMovementEvents';
import type { D6Roller, DiceRoller } from '@/utils/gameplay/diceTypes';

import { getHeatMovementPenalty } from '@/constants/heat';
import { GameEventType } from '@/types/gameplay';
import {
  type Facing,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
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
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSession';
import { appendInteractiveMovementTerrainEffects } from '@/utils/gameplay/gameSessionMovementTerrain';
import { createD6Roller } from '@/utils/gameplay/gameSessionPSRResolution';
import {
  calculateMovementHeat,
  getMaxMP,
  gridWithUnitOccupants,
  getHullDownEntryCost,
  getHullDownExitCost,
  getStandingCost,
  hasPendingStandaloneStandUp,
  resolveRuntimeMovementCapability,
  validateCommittedMovement,
} from '@/utils/gameplay/movement';
import {
  pendingAltitudeControlMovementCost,
  type IPendingAltitudeControlMovementCost,
} from '@/utils/gameplay/movement/altitudeControlAccounting';
import { automaticWigeLandingRuntimePatch } from '@/utils/gameplay/movement/automaticWigeLanding';
import {
  pendingConversionMovementCost,
  type IPendingConversionMovementCost,
} from '@/utils/gameplay/movement/conversionAccounting';
import { pendingRuntimeMovementOptions } from '@/utils/gameplay/movement/declaredOptions';
import { hexesEnteredAlongPath } from '@/utils/gameplay/movement/eventPath';
import { hexesMovedSinceGearChange } from '@/utils/gameplay/movement/mixedMove';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { movementAttemptsStandUp } from '@/utils/gameplay/standUpRules';

import {
  appendInteractiveMovementInvalid,
  hullDownEntryInvalidDetails,
  hullDownGoProneInvalidDetails,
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
  /** Optional authoritative roller for stand-up PSR resolution. */
  readonly diceRoller?: DiceRoller;
  /** Normal GET_UP or TacOps CAREFUL_STAND for prone stand-up attempts. */
  readonly standUpMode?: StandUpMode;
  /** MegaMek HULL_DOWN posture transition for standing Mek-style units. */
  readonly hullDownEntryAttempt?: boolean;
  /** MegaMek GO_PRONE posture transition from hull-down to prone. */
  readonly goProneAttempt?: boolean;
}

/**
 * Declare and lock a unit's movement for the current Movement phase.
 * Returns the unchanged session when the unit id is unknown (callers
 * treat a missing unit as a no-op). When no explicit path is given the
 * event path is rebuilt from the grid so movement costs stay in
 * lockstep with the pathfinder.
 */
export function applyInteractiveSessionMovement(
  input: IApplyMovementInput,
): IGameSession {
  const unit = input.session.currentState.units[input.unitId];
  if (!unit) return input.session;

  const from = unit.position;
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
  const validation = validateCommittedMovement({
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

  if (input.hullDownEntryAttempt === true) {
    const invalidHullDownEntryDetails = hullDownEntryInvalidDetails({
      unit,
      movementCapability,
      from,
      to: input.to,
      facing: input.facing,
      movementType: input.movementType,
      optionalRules: input.session.config.optionalRules,
    });
    const priorStandingCost =
      hasJustStood && movementCapability
        ? getStandingCost(movementCapability, 'normal')
        : 0;
    const hullDownEntryCost = movementCapability
      ? getHullDownEntryCost(unit, movementCapability) + priorStandingCost
      : 0;
    const effectiveWalkMp = movementCapability
      ? getMaxMP(
          movementCapability,
          MovementType.Walk,
          getHeatMovementPenalty(unit.heat),
        )
      : 0;
    const combinedHullDownInvalidDetails =
      invalidHullDownEntryDetails ??
      (priorStandingCost > 0 && effectiveWalkMp < hullDownEntryCost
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
        mpCost: hullDownEntryCost,
        heatGenerated: 0,
      });
    }

    let session = input.session;
    session = declareMovement(
      session,
      input.unitId,
      from,
      from,
      unit.facing,
      MovementType.Walk,
      hullDownEntryCost,
      inPlaceWalkHeat(movementCapability),
      [from],
      { hullDownEntryAttempt: true },
    );
    session = lockMovement(session, input.unitId);
    return session;
  }

  if (input.goProneAttempt === true) {
    const invalidGoProneDetails = hullDownGoProneInvalidDetails({
      unit,
      movementCapability,
      from,
      to: input.to,
      facing: input.facing,
      movementType: input.movementType,
    });
    if (invalidGoProneDetails) {
      return appendInteractiveMovementInvalid({
        session: input.session,
        unitId: input.unitId,
        from,
        to: input.to,
        facing: input.facing,
        movementType: input.movementType,
        reason: 'InvalidDestination',
        details: invalidGoProneDetails,
        mpCost: 0,
        heatGenerated: 0,
      });
    }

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

  const standUpAttempt =
    movementCapability !== undefined &&
    movementAttemptsStandUp(unit, input.movementType);
  const hullDownExitAttempt =
    movementCapability !== undefined &&
    getHullDownExitCost(unit, movementCapability, input.movementType) > 0;

  const boosted = appendMovementBoosterChecks(
    input.session,
    {
      unit,
      capability: movementCapability,
      movementType: input.movementType,
      mpUsed: validation.mpCost + shakeOffMp,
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
          movementType: input.movementType,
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

    if (!standUpSucceeded) return session;
  }

  session = declareMovement(
    session,
    input.unitId,
    from,
    input.to,
    input.facing,
    input.movementType,
    validation.mpCost + shakeOffMp,
    validation.heatGenerated,
    validation.path,
    {
      movementByUnit: input.movementByUnit,
      grid: input.grid,
      backward: input.backward || validation.backward,
      backwardHexes: validation.backwardHexes,
      shakeOffSwarm: input.shakeOffSwarm,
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
  session = lockMovement(session, input.unitId);
  return session;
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

function inPlaceWalkHeat(
  movementCapability: IMovementCapability | undefined,
): number {
  return calculateMovementHeat(MovementType.Walk, 0, {
    movementMode: movementCapability?.movementMode,
    movementHeatProfile: movementCapability?.movementHeatProfile,
    partialWingJumpBonus: movementCapability?.partialWingJumpBonus,
  });
}

/**
 * Emit the in-place `MovementDeclared` + `MovementLocked` pair for a failed
 * stand-up attempt. Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 * `MoveStep.java:580`, `GetUpStep.java:62-63`, `CarefulStandStep.java:61-67`,
 * `MovePathHandler.java:1070,1234-1236,3037-3063`, `Compute.java:3055-3060,3099-3146`
 * — standing in place spends stand-up MP without entering a hex, so actual
 * distance (`delta_distance` / `hexesMoved`) MUST be recorded as `0`.
 */
function commitFailedStandUpMovement(input: {
  readonly session: IGameSession;
  readonly unitId: string;
  readonly from: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly movementCapability: IMovementCapability;
  readonly standUpMode: StandUpMode;
  readonly pendingConversion: IPendingConversionMovementCost;
  readonly pendingAltitudeControl: IPendingAltitudeControlMovementCost;
}): IGameSession {
  const failedStandPath: readonly IHexCoordinate[] = [input.from];
  const spentMp =
    getStandingCost(input.movementCapability, input.standUpMode) +
    input.pendingConversion.mpCost +
    input.pendingAltitudeControl.mpCost;
  let session = declareMovement(
    input.session,
    input.unitId,
    input.from,
    input.from,
    input.facing,
    input.movementType,
    spentMp,
    inPlaceWalkHeat(input.movementCapability),
    failedStandPath,
    {
      standUpAttempt: true,
      standUpSucceeded: false,
      standUpMode: input.standUpMode,
      ...pendingRuntimeMovementOptions(
        input.pendingConversion,
        input.pendingAltitudeControl,
      ),
      hexesMoved: hexesEnteredAlongPath(failedStandPath),
    },
  );
  session = lockMovement(session, input.unitId);
  return session;
}
