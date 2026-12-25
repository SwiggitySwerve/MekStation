import type { IUnitGameState } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { AerospaceArc } from '@/types/unit/AerospaceInterfaces';

import type { D6Roller } from '../diceTypes';

import { ejectionEvents, hasAutomaticSeat, recordedRules } from '../ejection';
import { createDamageAppliedEvent } from '../gameEvents';
import { appendUnitDestroyedEvent } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionEvents';
import { AerospaceEventType } from './events';
import { getArcArmor } from './state';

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
  const newSI = Math.max(0, state.currentSI - points);
  const destroyed = newSI === 0;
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
    // No location is rolled; the armor there stays as it is.
    location: AerospaceArc.NOSE,
    damage: points,
    // MegaMek lowers the structure alone, which is no damage of the phase.
    phaseDamage: 0,
    armorRemaining: getArcArmor(state, AerospaceArc.NOSE),
    structureRemaining: newSI,
    locationDestroyed: destroyed,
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
        damageApplied: points,
        // Nothing is halved: the damage is what the structure lost.
        halvedFrom: points,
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
