import type { IUnitGameState } from '@/types/gameplay';

import { MovementType } from '@/types/gameplay';

import { clearPendingAltitudeControlMovementCost } from './altitudeControlAccounting';
import { clearPendingConversionMovementCost } from './conversionAccounting';
import { hasPoorPerformance } from './poorPerformance';

const MAX_STANDARD_BOOSTER_FAILURE_LEVEL = 6;

function normalizeBoosterTurnsUsed(value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return 0;
  return Math.max(
    0,
    Math.min(MAX_STANDARD_BOOSTER_FAILURE_LEVEL, Math.trunc(value)),
  );
}

function advanceBoosterTurnCounter(options: {
  readonly used: boolean | undefined;
  readonly turnsUsed: number | undefined;
  readonly failureLevelIncreasedLastTurn: boolean | undefined;
}): {
  readonly turnsUsed: number;
  readonly failureLevelIncreasedLastTurn: boolean;
} {
  const turnsUsed = normalizeBoosterTurnsUsed(options.turnsUsed);

  if (options.used === true) {
    return {
      turnsUsed: Math.min(turnsUsed + 1, MAX_STANDARD_BOOSTER_FAILURE_LEVEL),
      failureLevelIncreasedLastTurn: true,
    };
  }

  const idleDecay = options.failureLevelIncreasedLastTurn === true ? 2 : 1;
  return {
    turnsUsed: Math.max(0, turnsUsed - idleDecay),
    failureLevelIncreasedLastTurn: false,
  };
}

function shouldTrackMASC(unit: IUnitGameState): boolean {
  return (
    unit.hasMASC === true ||
    unit.activeMASC === true ||
    unit.mascTurnsUsed !== undefined ||
    unit.mascFailureLevelIncreasedLastTurn !== undefined
  );
}

function shouldTrackSupercharger(unit: IUnitGameState): boolean {
  return (
    unit.hasSupercharger === true ||
    unit.activeSupercharger === true ||
    unit.superchargerTurnsUsed !== undefined ||
    unit.superchargerFailureLevelIncreasedLastTurn !== undefined
  );
}

/**
 * The fields a movement reset writes, in the order it writes them. Spread them
 * over a unit once instead of copying the unit per step.
 *
 * MegaMek 48fcb2f64 Entity.incrementMASCAndSuperchargerLevels (16388–16414),
 * called by Mek.newRound (1240), advances use before clearing activation. A
 * booster armed but not needed for the distance moved was not used.
 * Movement entry also resets movement, but must not advance counters twice.
 */
export function perTurnMovementFields(
  unit: IUnitGameState,
  options: { readonly advanceBoosterCounters?: boolean } = {},
): Partial<IUnitGameState> {
  const movement: Partial<IUnitGameState> = {
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    movedBackwardThisTurn: false,
    usedMechanicalJumpBoosterThisTurn: false,
    isEvading: false,
    evasionBonus: undefined,
    // Preserve absence for dormant units in existing replay digests.
    sprintedThisTurn: unit.sprintedThisTurn === undefined ? undefined : false,
    ...(unit.skiddedThisTurn ? { skiddedThisTurn: false } : {}),
    ...(unit.convertedThisTurn ? { convertedThisTurn: undefined } : {}),
    ...(unit.movingOnAfterFall ? { movingOnAfterFall: undefined } : {}),
    ...(unit.roadBonusLost ? { roadBonusLost: undefined } : {}),
  };
  if (options.advanceBoosterCounters === false) return movement;

  return {
    ...movement,
    ...(hasPoorPerformance(unit)
      ? {
          movementMpLastTurn: unit.movementMpThisTurn ?? 0,
          movementMpThisTurn: 0,
        }
      : {}),
    ...(shouldTrackMASC(unit) ? advancedMASCFields(unit) : {}),
    ...(shouldTrackSupercharger(unit) ? advancedSuperchargerFields(unit) : {}),
  };
}

function advancedMASCFields(unit: IUnitGameState): Partial<IUnitGameState> {
  const counter = advanceBoosterTurnCounter({
    used: unit.mascUsedThisTurn,
    turnsUsed: unit.mascTurnsUsed,
    failureLevelIncreasedLastTurn: unit.mascFailureLevelIncreasedLastTurn,
  });
  return {
    activeMASC: false,
    ...(unit.mascUsedThisTurn ? { mascUsedThisTurn: false } : {}),
    mascTurnsUsed: counter.turnsUsed,
    mascFailureLevelIncreasedLastTurn: counter.failureLevelIncreasedLastTurn,
  };
}

function advancedSuperchargerFields(
  unit: IUnitGameState,
): Partial<IUnitGameState> {
  const counter = advanceBoosterTurnCounter({
    used: unit.superchargerUsedThisTurn,
    turnsUsed: unit.superchargerTurnsUsed,
    failureLevelIncreasedLastTurn:
      unit.superchargerFailureLevelIncreasedLastTurn,
  });
  return {
    activeSupercharger: false,
    ...(unit.superchargerUsedThisTurn
      ? { superchargerUsedThisTurn: false }
      : {}),
    superchargerTurnsUsed: counter.turnsUsed,
    superchargerFailureLevelIncreasedLastTurn:
      counter.failureLevelIncreasedLastTurn,
  };
}

/** `unit` without the pending costs a movement reset clears. */
export function clearPendingMovementCosts(
  unit: IUnitGameState,
): IUnitGameState {
  return clearPendingAltitudeControlMovementCost(
    clearPendingConversionMovementCost(unit),
  );
}

/** A copy of `unit` reset for a new turn's movement. */
export function resetPerTurnMovementState(
  unit: IUnitGameState,
  options: { readonly advanceBoosterCounters?: boolean } = {},
): IUnitGameState {
  return clearPendingMovementCosts({
    ...unit,
    ...perTurnMovementFields(unit, options),
  });
}
