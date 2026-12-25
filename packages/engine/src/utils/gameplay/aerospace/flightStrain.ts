/**
 * What hard flying does to an aircraft and its pilot. MegaMek 48fcb2f64 adds
 * the thrust up until the aircraft enters a new hex, and once more at the end
 * of the move, and rolls for each such sum (MovePathHandler.java:2613-2686).
 */
import type { IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { PSRTrigger } from '@/types/gameplay';

import type { IAerospaceCombatState } from './state';

import { roll2d6, type D6Roller } from '../diceTypes';
import { createPSRResolvedEvent } from '../gameEvents';
import { appendEvent } from '../gameSessionEvents';
import { appendPilotDamage } from '../unitFall';
import { controlRollTarget } from './controlRoll';
import { appendStructureLoss } from './structureLoss';

export interface IStrainCheck {
  readonly reasonCode: PSRTrigger.StructuralStress | PSRTrigger.GForces;
  readonly reason: string;
  readonly targetNumber: number;
}

function aeroStateOf(
  unit: IUnitGameState | undefined,
): IAerospaceCombatState | undefined {
  return unit?.combatState?.kind === 'aero' && !unit.destroyed
    ? unit.combatState.state
    : undefined;
}

/**
 * The roll that `thrust` in one hex calls for above the structural integrity
 * (IAero.java:324-336). MegaMek notes a move above safe thrust only when it is
 * over (:1235), so this roll does not know of it. `velocity` is that before
 * the move: an ordinary change counts from the next turn (:3283-3306).
 */
function structureCheck(
  unit: IUnitGameState,
  thrust: number,
  velocity: number,
): IStrainCheck | undefined {
  const state = aeroStateOf(unit);
  if (!state || thrust <= state.currentSI) return undefined;
  const { flight: _, ...before } = state;
  return {
    reasonCode: PSRTrigger.StructuralStress,
    reason: `${thrust} thrust in one hex, structural integrity ${state.currentSI}`,
    targetNumber: controlRollTarget(
      unit,
      { ...before, currentVelocity: velocity },
      thrust - state.currentSI,
    ),
  };
}

/** The roll of the pilot, who bears twice their health (:2676-2682). */
function pilotCheck(
  unit: IUnitGameState,
  thrust: number,
): IStrainCheck | undefined {
  const bears = 2 * (6 - unit.pilotWounds);
  if (!aeroStateOf(unit) || thrust <= bears) return undefined;
  return {
    reasonCode: PSRTrigger.GForces,
    reason: `${thrust} thrust in one hex, the pilot bears ${bears}`,
    targetNumber: 2 + (thrust - bears) + 2 * unit.pilotWounds,
  };
}

/** The rolls a flight calls for, before any of them has done harm. */
export function strainChecks(
  unit: IUnitGameState,
  thrustByHex: readonly number[],
  velocityBefore: number,
): readonly IStrainCheck[] {
  return thrustByHex.flatMap((thrust) =>
    [
      structureCheck(unit, thrust, velocityBefore),
      pilotCheck(unit, thrust),
    ].filter((check) => check !== undefined),
  );
}

/**
 * Roll for each hex of a flight just recorded. A failure costs a point of
 * structure or wounds the pilot, and the next hex is rolled with what is left.
 */
export function appendFlightStrain<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  thrustByHex: readonly number[],
  velocityBefore: number,
  d6Roller: D6Roller,
): Log {
  let current = log;
  const unitNow = () => current.currentState.units[unitId];
  /** Roll the check, if there is one, and say whether it failed. */
  const fails = (
    check: IStrainCheck | undefined,
    unit: IUnitGameState,
    needsPilot: boolean,
  ): boolean => {
    if (!check) return false;
    const { total } = roll2d6(d6Roller);
    const passed =
      total >= check.targetNumber && (unit.pilotConscious || !needsPilot);
    current = appendEvent(
      current,
      createPSRResolvedEvent({
        ...check,
        gameId: current.id,
        sequence: current.events.length,
        turn: current.currentState.turn,
        phase: current.currentState.phase,
        unitId,
        roll: total,
        modifiers: check.targetNumber - (unit.piloting ?? 5),
        passed,
      }),
    );
    return !passed;
  };
  for (const thrust of thrustByHex) {
    let unit = unitNow();
    const state = aeroStateOf(unit);
    if (!unit || !state) return current;
    if (fails(structureCheck(unit, thrust, velocityBefore), unit, true)) {
      current = appendStructureLoss(current, unit, 1, d6Roller);
      unit = unitNow();
      if (!unit || unit.destroyed) return current;
    }
    if (fails(pilotCheck(unit, thrust), unit, false)) {
      current = appendPilotDamage(
        { session: current, unitId, d6Roller },
        1,
        'g_forces',
      ) as Log;
    }
  }
  return current;
}
