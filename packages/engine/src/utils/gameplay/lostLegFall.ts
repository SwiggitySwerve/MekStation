import type { ICombatLog, IPendingPSR, IUnitGameState } from '@/types/gameplay';

import { GameEventType, PSRTrigger } from '@/types/gameplay';

import { createPSRTriggeredEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { isLegLost } from './legDamage';
import { isLegLocation } from './legLocations';
import { canFall } from './movement/terrainPsrTriggers';
import { lostLegModifier } from './pilotingSkillRolls/legModifiers';

/** What the scan below reads of an event, whatever its type. */
interface ILegEvent {
  readonly unitId?: string;
  readonly location?: string;
  readonly locationDestroyed?: boolean;
  readonly reasonCode?: PSRTrigger;
  /** A HarJel critical that opened its location. */
  readonly breached?: boolean;
  /** A breach that Edge prevented. */
  readonly held?: boolean;
}

/**
 * The legs a unit lost this turn and has not yet fallen for, read back from
 * the end of the log. A fall, a stand-up or a check already queued for a lost
 * leg settles what came before it. A leg that is back, by a game master's
 * correction, no longer counts. A breached leg counts where `isLegLost` says so.
 */
function unsettledLostLegs(
  events: ICombatLog['events'],
  turn: number,
  unit: IUnitGameState,
): ReadonlySet<string> {
  const legs = new Set<string>();
  for (let index = events.length - 1; index >= 0; index--) {
    const { turn: at, type, payload } = events[index]!;
    if (at < turn) break;
    const event = payload as ILegEvent;
    if (event.unitId !== unit.id) continue;
    if (
      type === GameEventType.UnitFell ||
      type === GameEventType.UnitStood ||
      (type === GameEventType.PSRTriggered &&
        event.reasonCode === PSRTrigger.LegDestroyed)
    )
      break;
    const lost =
      type === GameEventType.LocationDestroyed ||
      (type === GameEventType.DamageApplied && event.locationDestroyed) ||
      (type === GameEventType.LocationBreached && !event.held) ||
      (type === GameEventType.CriticalHitResolved && event.breached);
    if (
      lost &&
      event.location !== undefined &&
      isLegLocation(event.location, unit) &&
      isLegLost(unit, event.location)
    )
      legs.add(event.location);
  }
  return legs;
}

/**
 * The check a unit owes for a leg it lost: a standing 'Mech fails it without a
 * roll, however the leg went (MegaMek 48fcb2f64 Mek.destroyLocation,
 * Mek.java:6279-6284). So does one whose leg is breached under the Core house
 * rule; that leg adds nothing beyond a lost leg's own modifier
 * (TWGameManager.breachLocation, TWGameManager.java:23897-23902).
 */
export function lostLegPSR(
  events: ICombatLog['events'],
  turn: number,
  unit: IUnitGameState,
): IPendingPSR | undefined {
  if (unit.destroyed || unit.hasEjected || !canFall(unit)) return undefined;
  const legs = unsettledLostLegs(events, turn, unit);
  if (legs.size === 0) return undefined;
  const off = [...legs].filter((leg) => unit.destroyedLocations.includes(leg));
  return {
    entityId: unit.id,
    reason: off.length > 0 ? 'Leg destroyed' : 'Leg breached',
    reasonCode: PSRTrigger.LegDestroyed,
    additionalModifier: lostLegModifier(unit, off.length),
    triggerSource: PSRTrigger.LegDestroyed,
    automaticFailure: true,
  };
}

/** Queue the check of every unit that lost a leg and has not fallen for it. */
export function queueLostLegPSRs<Log extends ICombatLog>(session: Log): Log {
  let current = session;
  for (const unit of Object.values(session.currentState.units)) {
    const entry = session.units?.find(({ id }) => id === unit.id);
    const psr = lostLegPSR(current.events, current.currentState.turn, {
      ...unit,
      unitType: unit.unitType ?? entry?.unitType,
    });
    if (!psr) continue;
    const { entityId, ...check } = psr;
    current = appendEvent(
      current,
      createPSRTriggeredEvent({
        ...check,
        gameId: current.id,
        sequence: current.events.length,
        turn: current.currentState.turn,
        phase: current.currentState.phase,
        unitId: entityId,
        basePilotingSkill: unit.piloting ?? entry?.piloting,
      }),
    );
  }
  return current;
}
