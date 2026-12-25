/**
 * What hard flying does to an aircraft and its pilot. MegaMek 48fcb2f64 adds
 * the thrust up until the aircraft enters a new hex, and once more at the end
 * of the move, and rolls for each such sum (MovePathHandler.java:2613-2686).
 */
import type { IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { PSRTrigger } from '@/types/gameplay';
import { STRUCTURE_ALONE } from '@/types/unit/AerospaceArcTypes';

import type { IAerospaceCombatState } from './state';

import { roll2d6, type D6Roller } from '../diceTypes';
import { ejectionEvents, hasAutomaticSeat, recordedRules } from '../ejection';
import {
  createDamageAppliedEvent,
  createPSRResolvedEvent,
} from '../gameEvents';
import { appendUnitDestroyedEvent } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionEvents';
import { appendPilotDamage } from '../unitFall';
import { controlRollTarget } from './controlRoll';
import { AerospaceEventType } from './events';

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

/** One point of structure lost; the last one fires the seat first. */
function appendStructureLoss<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  state: IAerospaceCombatState,
  d6Roller: D6Roller,
): Log {
  const { phase, turn } = log.currentState;
  const newSI = state.currentSI - 1;
  const destroyed = newSI <= 0;
  const left =
    destroyed && hasAutomaticSeat(unit, recordedRules(log.events))
      ? ejectionEvents(log, unit.id, { d6Roller, reason: 'automatic' }).reduce(
          appendEvent,
          log,
        )
      : log;
  const event = createDamageAppliedEvent({
    gameId: left.id,
    sequence: left.events.length,
    turn,
    phase,
    unitId: unit.id,
    sourceUnitId: unit.id,
    location: STRUCTURE_ALONE,
    damage: 1,
    // MegaMek lowers the structure alone, which is no damage of the phase.
    phaseDamage: 0,
    armorRemaining: 0,
    structureRemaining: newSI,
    locationDestroyed: false,
    aerospaceState: {
      ...state,
      currentSI: newSI,
      ...(destroyed && { destroyed: true }),
    },
    aerospaceEvents: [
      {
        type: AerospaceEventType.SI_REDUCED,
        unitId: unit.id,
        previousSI: state.currentSI,
        newSI,
        damageApplied: 1,
        halvedFrom: 1,
      },
      ...(destroyed
        ? [
            {
              type: AerospaceEventType.UNIT_DESTROYED as const,
              unitId: unit.id,
              cause: 'si_zero' as const,
            },
          ]
        : []),
    ],
  });
  const hurt = appendEvent(left, event);
  return destroyed
    ? appendUnitDestroyedEvent(hurt, {
        turn,
        phase,
        unitId: unit.id,
        cause: 'damage',
      })
    : hurt;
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
      current = appendStructureLoss(current, unit, state, d6Roller);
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
