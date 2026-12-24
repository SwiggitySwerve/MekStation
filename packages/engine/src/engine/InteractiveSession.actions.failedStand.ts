/**
 * The record a failed stand-up leaves: it spends MP where the unit lies.
 */
import type { IGameSession } from '@/types/gameplay/GameSessionInterfaces';
import type { StandUpMode } from '@/types/gameplay/GameSessionMovementEvents';
import type { DiceRoller } from '@/utils/gameplay/diceTypes';

import { getHeatMovementPenalty } from '@/constants/heat';
import {
  type Facing,
  MovementType,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from '@/types/gameplay/HexGridInterfaces';
import {
  attemptStandUp,
  declareMovement,
  lockMovement,
  lockMovementUnlessMovingOn,
} from '@/utils/gameplay/gameSession';
import {
  calculateMovementHeat,
  getMaxMP,
  getStandingCost,
} from '@/utils/gameplay/movement';
import {
  pendingAltitudeControlMovementCost,
  type IPendingAltitudeControlMovementCost,
} from '@/utils/gameplay/movement/altitudeControlAccounting';
import {
  pendingConversionMovementCost,
  type IPendingConversionMovementCost,
} from '@/utils/gameplay/movement/conversionAccounting';
import { pendingRuntimeMovementOptions } from '@/utils/gameplay/movement/declaredOptions';
import { hexesEnteredAlongPath } from '@/utils/gameplay/movement/eventPath';
import {
  movingOnRefusal,
  mpSpentBeforeFall,
  standInPlaceAfterFall,
} from '@/utils/gameplay/movement/movingOnAfterFall';

export function inPlaceWalkHeat(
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
export function commitFailedStandUpMovement(input: {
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
  const unit = input.session.currentState.units[input.unitId]!;
  const { movementType, mpUsed: spentMp } = standInPlaceAfterFall(
    unit,
    getMaxMP(
      input.movementCapability,
      MovementType.Walk,
      getHeatMovementPenalty(unit.heat),
    ),
    {
      movementType: input.movementType,
      mpUsed:
        getStandingCost(input.movementCapability, input.standUpMode) +
        input.pendingConversion.mpCost +
        input.pendingAltitudeControl.mpCost,
    },
  );
  const session = declareMovement(
    input.session,
    input.unitId,
    input.from,
    input.from,
    input.facing,
    movementType,
    spentMp,
    movementType === input.movementType
      ? inPlaceWalkHeat(input.movementCapability)
      : calculateMovementHeat(movementType, 0, {
          movementMode: input.movementCapability.movementMode,
          movementHeatProfile: input.movementCapability.movementHeatProfile,
        }),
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
  // A stand that cannot succeed is no fall to move on from.
  const last = input.session.events.at(-1)?.payload;
  const impossible =
    !!last && 'automaticFailure' in last && last.automaticFailure === true;
  return impossible
    ? lockMovement(session, input.unitId)
    : lockMovementUnlessMovingOn(
        session,
        input.unitId,
        input.movementCapability,
      );
}

/**
 * The standalone stand order. After a fall it must fit the MP left, and a
 * failed try records what it spent, or it could be tried for ever.
 */
export function attemptOrderedStandUp(
  session: IGameSession,
  unitId: string,
  diceRoller: DiceRoller | undefined,
  mode: StandUpMode | undefined,
  movementCapability: IMovementCapability | undefined,
  grid: IHexGrid | undefined,
): IGameSession {
  const unit = session.currentState.units[unitId]!;
  const standUpMode = mode ?? 'normal';
  const attempt = (record?: (after: IGameSession) => IGameSession) =>
    attemptStandUp(
      session,
      unitId,
      diceRoller,
      mode,
      movementCapability,
      grid,
      record,
    );
  if (!unit.movingOnAfterFall || !movementCapability) return attempt();

  const runMP = getMaxMP(
    movementCapability,
    MovementType.Run,
    getHeatMovementPenalty(unit.heat),
  );
  if (
    movingOnRefusal(unit, MovementType.Walk, standUpMode) ||
    runMP - mpSpentBeforeFall(unit) <
      getStandingCost(movementCapability, standUpMode)
  ) {
    return session;
  }
  return attempt((after) =>
    commitFailedStandUpMovement({
      session: after,
      unitId,
      from: unit.position,
      facing: unit.facing,
      movementType: MovementType.Walk,
      movementCapability,
      standUpMode,
      pendingConversion: pendingConversionMovementCost(unit),
      pendingAltitudeControl: pendingAltitudeControlMovementCost(unit),
    }),
  );
}
