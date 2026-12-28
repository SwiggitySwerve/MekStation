/**
 * Project an accepted route with the same declaration, state fold, terrain
 * checks and movement modifiers used at lock. No dice, events or mutations.
 */
import { getHeatMovementPenalty } from '@/constants/heat';
import {
  PSRTrigger,
  type MovementType,
  type Facing,
  type IGameSession,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
  type IUnitGameState,
  type StandUpMode,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { CommittedMovementValidationResult } from './commitValidation';

import { movementDeclaredPayload } from '../gameEvents/movementDeclared';
import {
  forecastMovementChecks,
  type IMovementCheckForecast,
} from '../gameSessionMovementTerrain';
import { getGoProneMpCost } from '../gameSessionProne';
import { applyMovementDeclared } from '../gameState/actionLocking';
import {
  movementBoosterChecks,
  movementBoosterPsr,
} from '../movementBoosterCheck';
import {
  movementAttemptsStandUp,
  projectRosterStandUpPsr,
} from '../standUpRules';
import {
  calculateAttackerMovementModifier,
  calculateTMM,
} from '../toHit/movementModifiers';
import { buildWeaponAttackTargetToHitState } from '../toHit/stateHydration';
import { pendingAltitudeControlMovementCost } from './altitudeControlAccounting';
import { pendingConversionMovementCost } from './conversionAccounting';
import { getsUpForOrder, standUpHeatCost } from './declaredHeat';
import { pendingRuntimeMovementOptions } from './declaredOptions';
import { getHullDownExitCost } from './hullDownExit';
import { hexesMovedSinceGearChange } from './mixedMove';
import { orderOfTheTurn } from './movingOnAfterFall';
import { moverBeforeProne } from './postureMove';
import { standingMover } from './sprint';
import { terrainAt, terrainFeaturesFromTag } from './terrainFeatureQueries';

export interface IAcceptedMoveForecast {
  readonly heatGenerated: number;
  readonly attackerToHitModifier: number;
  readonly evasion: number;
  readonly checks: readonly IMovementCheckForecast[];
}

// A declaration with a guaranteed failed stand still records that failure at
// commit. No route, evasion or terrain roll follows it.
interface IBlockedMoveForecast {
  readonly blockedReason: string;
  readonly checks: readonly [];
}

interface IAcceptedMoveInput {
  readonly session: IGameSession;
  readonly unit: IUnitGameState;
  readonly grid: IHexGrid;
  readonly capability: IMovementCapability;
  readonly movementType: MovementType;
  readonly facing: Facing;
  readonly to: IHexCoordinate;
  readonly standUpMode?: StandUpMode;
  /** A prone unit turns in its hex and does not get up. */
  readonly stayProne?: boolean;
  /** The move ends with the unit dropping prone. */
  readonly goProneAttempt?: boolean;
  readonly validated: Pick<
    Extract<CommittedMovementValidationResult, { valid: true }>,
    'path' | 'mpCost' | 'heatGenerated' | 'backward' | 'backwardHexes'
  >;
}

export function forecastAcceptedMove({
  session,
  unit,
  grid,
  capability,
  movementType,
  to,
  facing,
  validated,
  standUpMode,
  stayProne,
  goProneAttempt,
}: IAcceptedMoveInput): IAcceptedMoveForecast | IBlockedMoveForecast {
  const mover = moverBeforeProne(unit, goProneAttempt);
  const standUpAttempt = movementAttemptsStandUp(unit, movementType, stayProne);
  const rosterUnit = standUpAttempt
    ? session.units.find((entry) => entry.id === unit.id)
    : undefined;
  const stand =
    rosterUnit &&
    projectRosterStandUpPsr(
      standingMover(unit, movementType),
      rosterUnit,
      capability,
      standUpMode ?? 'normal',
      session.config.optionalRules,
      grid,
    );
  if (stand?.impossibleReason) {
    return { blockedReason: stand.impossibleReason, checks: [] };
  }

  // Price the route conditional on standing. The first roll is resolved
  // separately, before the engine can declare this movement.

  const ofTheTurn = orderOfTheTurn(session, unit, {
    heatGenerated: validated.heatGenerated,
    hexesMoved: hexesMovedSinceGearChange(
      validated.path,
      validated.backwardHexes,
    ),
  });
  const declared = movementDeclaredPayload({
    unitId: unit.id,
    from: unit.position,
    to,
    facing,
    movementType,
    mpUsed: validated.mpCost,
    heatGenerated: ofTheTurn.heatGenerated,
    path: validated.path,
    options: {
      ...pendingRuntimeMovementOptions(
        pendingConversionMovementCost(unit),
        pendingAltitudeControlMovementCost(unit),
      ),
      hexesMoved: ofTheTurn.hexesMoved,
      afterFall: ofTheTurn.afterFall,
      backward: validated.backward,
      backwardHexes: validated.backwardHexes,
      standUpAttempt,
      standUpSucceeded: standUpAttempt,
      standUpMode: standUpMode ?? 'normal',
      stayProne,
      goProneAttempt,
      goProneMpCost: getGoProneMpCost(unit),
      hullDownExitAttempt:
        !stayProne && getHullDownExitCost(mover, capability, movementType) > 0,
    },
  });
  const moved = entryAt(
    applyMovementDeclared(session.currentState, declared).units,
    unit.id,
  );
  const target = buildWeaponAttackTargetToHitState(
    moved,
    false,
    terrainFeaturesFromTag(terrainAt(grid, to)),
  );
  const checks = forecastMovementChecks(session, {
    grid,
    declared,
    fromFacing: unit.facing,
    mover: moved,
    capability,
  });
  const boosterChecks = movementBoosterChecks({
    unit,
    capability,
    movementType,
    mpUsed: validated.mpCost,
    heatPenalty: getHeatMovementPenalty(unit.heat),
    optionalRules: session.config.optionalRules,
  }).map((check) => {
    const psr = movementBoosterPsr(unit, check, session.config.optionalRules);
    return {
      reason: psr.reason,
      reasonCode: psr.reasonCode,
      hex: unit.position,
      step: 0,
      additionalModifier: 0,
      targetNumber: check.targetNumber - check.rollModifier,
    };
  });
  return {
    // The declaration leaves out the try to get up.
    heatGenerated:
      declared.heatGenerated +
      (!stayProne && getsUpForOrder(mover, movementType)
        ? standUpHeatCost(unit)
        : 0),
    attackerToHitModifier: calculateAttackerMovementModifier(
      movementType,
      target,
    ).value,
    evasion: calculateTMM(movementType, target.hexesMoved, target).value,
    checks: [
      ...boosterChecks,
      ...(stand?.required
        ? [
            {
              reason: stand.reason,
              reasonCode: PSRTrigger.StandingUp,
              hex: unit.position,
              step: 0,
              additionalModifier: stand.modifier,
              targetNumber: stand.targetNumber,
            },
          ]
        : []),
      ...checks,
    ],
  };
}
