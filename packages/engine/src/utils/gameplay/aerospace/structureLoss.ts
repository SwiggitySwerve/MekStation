import type { IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { STRUCTURE_ALONE } from '@/types/unit/AerospaceArcTypes';

import type { D6Roller } from '../diceTypes';
import type { IAerospaceCombatState } from './state';

import { ejectionEvents, hasAutomaticSeat, recordedRules } from '../ejection';
import { createDamageAppliedEvent } from '../gameEvents';
import { appendUnitDestroyedEvent } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionEvents';
import { AerospaceEventType, type AerospaceEvent } from './events';

/**
 * What `points` of structure lost past the armor leave of an aircraft, and the
 * events of that loss.
 */
export function structureAloneLoss(
  state: IAerospaceCombatState,
  unitId: string,
  points: number,
): {
  readonly newSI: number;
  readonly destroyed: boolean;
  readonly aerospaceState: IAerospaceCombatState;
  readonly aerospaceEvents: AerospaceEvent[];
} {
  const newSI = Math.max(0, state.currentSI - points);
  const destroyed = newSI === 0;
  const aerospaceState: IAerospaceCombatState = {
    ...state,
    currentSI: newSI,
    ...(destroyed && { destroyed: true }),
  };
  const aerospaceEvents: AerospaceEvent[] = [
    {
      type: AerospaceEventType.SI_REDUCED,
      unitId,
      previousSI: state.currentSI,
      newSI,
      damageApplied: points,
      // Nothing is halved: the damage is what the structure lost.
      halvedFrom: points,
    },
    ...(destroyed
      ? [
          {
            type: AerospaceEventType.UNIT_DESTROYED as const,
            unitId,
            cause: 'si_zero' as const,
          },
        ]
      : []),
  ];
  return { newSI, destroyed, aerospaceState, aerospaceEvents };
}

/**
 * Points of structure an aircraft loses by itself, past its armor and with no
 * critical roll. The seat fires before the last of them, and before any
 * explosion (TWDamageManager.java:1370-1377, 1586-1625).
 */
export function appendStructureLoss<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  points: number,
  d6Roller: D6Roller,
  explosion = false,
): Log {
  if (unit.combatState?.kind !== 'aero') return log;
  const { state } = unit.combatState;
  const { phase, turn } = log.currentState;
  const { newSI, destroyed, aerospaceState, aerospaceEvents } =
    structureAloneLoss(state, unit.id, points);
  const left =
    (destroyed || explosion) &&
    hasAutomaticSeat(unit, recordedRules(log.events))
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
    damage: points,
    // MegaMek lowers the structure alone, which is no damage of the phase.
    phaseDamage: 0,
    armorRemaining: 0,
    structureRemaining: newSI,
    locationDestroyed: false,
    aerospaceState,
    aerospaceEvents,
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
