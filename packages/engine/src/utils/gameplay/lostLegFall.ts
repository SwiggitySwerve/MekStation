import type { ICombatLog, IPendingPSR, IUnitGameState } from '@/types/gameplay';

import { GameEventType, PSRTrigger } from '@/types/gameplay';

import { createPSRTriggeredEvent } from './gameEvents';
import { appendEvent } from './gameSessionCore';
import { isLegLocation } from './legLocations';
import { canFall } from './movement/terrainPsrTriggers';
import { lostLegModifier } from './pilotingSkillRolls/legModifiers';

/** What the scan below reads of an event, whatever its type. */
interface ILegEvent {
  readonly unitId?: string;
  readonly location?: string;
  readonly locationDestroyed?: boolean;
  readonly reasonCode?: PSRTrigger;
}

/**
 * The legs a unit lost this turn and has not yet fallen for, read back from
 * the end of the log. A fall, a stand-up or a check already queued for a lost
 * leg settles what came before it. A leg that is back, by a game master's
 * correction, no longer counts.
 */
function unsettledLostLegs(
  {
    events,
    currentState: { turn },
  }: Pick<ICombatLog, 'events'> & {
    readonly currentState: { readonly turn: number };
  },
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
      (type === GameEventType.DamageApplied && event.locationDestroyed);
    if (
      lost &&
      event.location !== undefined &&
      isLegLocation(event.location, unit) &&
      unit.destroyedLocations.includes(event.location)
    )
      legs.add(event.location);
  }
  return legs;
}

/**
 * The check a unit owes for a leg it lost: a standing 'Mech fails it without a
 * roll, however the leg went (MegaMek 48fcb2f64 Mek.destroyLocation,
 * Mek.java:6279-6284).
 */
export function lostLegPSR(
  log: Parameters<typeof unsettledLostLegs>[0],
  unit: IUnitGameState,
): IPendingPSR | undefined {
  if (unit.destroyed || unit.hasEjected || !canFall(unit)) return undefined;
  const legs = unsettledLostLegs(log, unit);
  if (legs.size === 0) return undefined;
  return {
    entityId: unit.id,
    reason: 'Leg destroyed',
    reasonCode: PSRTrigger.LegDestroyed,
    additionalModifier: lostLegModifier(unit, legs.size),
    triggerSource: PSRTrigger.LegDestroyed,
    automaticFailure: true,
  };
}

/** Queue the check of every unit that lost a leg and has not fallen for it. */
export function queueLostLegPSRs<Log extends ICombatLog>(session: Log): Log {
  let current = session;
  for (const unit of Object.values(session.currentState.units)) {
    const entry = session.units?.find(({ id }) => id === unit.id);
    const psr = lostLegPSR(current, {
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
