import type { IUnitGameState } from '@/types/gameplay';

import { HEAT_THRESHOLDS } from '@/constants/heat';

import { earlyRestartNumber, heldDownByShock } from './tasers';

/**
 * Shared heat-phase startup eligibility; event replay applies recorded results.
 * A unit shut down on purpose stays down (HeatResolver.java:630-671).
 */
export function canAttemptHeatStartup(
  unit: Pick<
    IUnitGameState,
    'shutdown' | 'empShutdownTurns' | 'manualShutdown' | 'shock' | 'combatState'
  >,
  heat: number,
): boolean {
  if (!unit.shutdown || heat > HEAT_THRESHOLDS.AUTO_SHUTDOWN - 1) return false;
  if (earlyRestartNumber(unit) !== undefined) return true;
  if (
    unit.manualShutdown ||
    heldDownByShock(unit) ||
    (unit.empShutdownTurns ?? 0) > 0
  ) {
    return false;
  }
  return true;
}

/**
 * The number a start-up takes, 0 for none: the early start after the taser of a
 * squad, which nobody has to be awake for, else that of the heat.
 */
export function heatStartupNumber(
  unit: Pick<IUnitGameState, 'shock' | 'combatState'>,
  heatNumber: number,
): number {
  return earlyRestartNumber(unit) ?? heatNumber;
}

/** Choose once before startup so a restart cannot immediately shut down again. */
export function getHeatStartupShutdownAction(
  unit: Pick<
    IUnitGameState,
    'shutdown' | 'empShutdownTurns' | 'manualShutdown' | 'shock' | 'combatState'
  >,
  heat: number,
): 'startup' | 'shutdown-check' | 'none' {
  if (unit.shutdown) {
    return canAttemptHeatStartup(unit, heat) ? 'startup' : 'none';
  }
  return heat >= HEAT_THRESHOLDS.SHUTDOWN_CHECK ? 'shutdown-check' : 'none';
}

/**
 * How a running unit resolves a heat-phase shutdown check at heat 14+.
 * Shared by the interactive session and the simulation runner.
 *
 * - `automatic`: heat 30+ shuts down without a roll and queues the
 *   reactor-shutdown PSR (MegaMek 48fcb2f64 HeatResolver.java:693-704).
 * - `crew-inactive`: below 30 an inactive (unconscious) crew cannot roll, so
 *   the unit shuts down without a roll and without a PSR
 *   (HeatResolver.java:706-712).
 * - `roll`: 2d6 against `getShutdownTN`; failure shuts down and queues the
 *   reactor-shutdown PSR (HeatResolver.java:717-751).
 */
type HeatShutdownCheck = 'automatic' | 'crew-inactive' | 'roll';

export function getHeatShutdownCheck(
  unit: Pick<IUnitGameState, 'pilotConscious'>,
  heat: number,
): HeatShutdownCheck {
  if (heat >= HEAT_THRESHOLDS.AUTO_SHUTDOWN) return 'automatic';
  return unit.pilotConscious ? 'roll' : 'crew-inactive';
}

/** Automatic startup needs no pilot action; a required roll needs a conscious pilot. */
export function canRollHeatStartup(
  unit: Pick<IUnitGameState, 'pilotConscious' | 'shock' | 'combatState'>,
  targetNumber: number,
): boolean {
  return (
    targetNumber > 0 &&
    (unit.pilotConscious || earlyRestartNumber(unit) !== undefined)
  );
}

/** Advance the represented EMP shutdown timer once at a new turn. */
export function advanceEmpShutdownTurns(remaining: number | undefined): number {
  return Math.max(0, Math.trunc(remaining ?? 0) - 1);
}
