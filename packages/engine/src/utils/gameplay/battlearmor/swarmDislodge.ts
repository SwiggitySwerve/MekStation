/**
 * A swarming squad thrown off its host, and what that costs it (MegaMek
 * 48fcb2f64, SwarmShakeOffHandler.java; TWGameManager.java:25036-25110).
 */

import type { ISwarmDismountedPayload } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType } from '@/types/gameplay';

import type { D6Roller } from '../diceTypes';

import {
  createDamageAppliedEvent,
  createSwarmDismountedEvent,
} from '../gameEvents';
import { createEventBase } from '../gameEvents/base';
import { appendUnitDestroyedEvent } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionEvents';
import { rollTrooper } from '../gameSessionSmallUnitResolution';
import { trooperIndexOf } from '../infantry/smallUnitLocations';
import { swarmHostId } from './swarm';

function livingTroopers(log: ICombatLog, squadId: string): string[] {
  return Object.entries(log.currentState.units[squadId]?.structure ?? {})
    .filter(
      ([location, points]) =>
        trooperIndexOf(location) !== undefined && points > 0,
    )
    .map(([location]) => location);
}

/** One hit on one trooper; what gets past his armor kills him. */
function hitTrooper<Log extends ICombatLog>(
  session: Log,
  squadId: string,
  location: string,
  damage: number,
): Log {
  const squad = session.currentState.units[squadId];
  if (!squad || damage <= 0) return session;
  const { phase, turn } = session.currentState;
  const plate = squad.armor[location] ?? 0;
  const killed = damage > plate;
  let current = appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId: squadId,
      location,
      damage: Math.min(damage, plate + 1),
      armorRemaining: Math.max(0, plate - damage),
      structureRemaining: killed ? 0 : 1,
      locationDestroyed: killed,
    }),
  );
  if (!killed) return current;
  current = appendEvent(current, {
    ...createEventBase(
      current.id,
      current.events.length,
      GameEventType.TrooperKilled,
      turn,
      phase,
      squadId,
    ),
    payload: {
      unitId: squadId,
      trooperIndex: trooperIndexOf(location) ?? 0,
      survivingTroopers: livingTroopers(current, squadId).length,
    },
  });
  return livingTroopers(current, squadId).length === 0
    ? appendUnitDestroyedEvent(current, {
        turn,
        phase,
        unitId: squadId,
        cause: 'damage',
      })
    : current;
}

/** Record that the squad is off its host, and why. */
export function appendSwarmEnd<Log extends ICombatLog>(
  session: Log,
  squadId: string,
  cause: ISwarmDismountedPayload['cause'],
  dismountDamage = 0,
): Log {
  const hostId = swarmHostId(session.currentState.units[squadId]);
  if (hostId === undefined) return session;
  const { phase, turn } = session.currentState;
  return appendEvent(
    session,
    createSwarmDismountedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId: squadId,
      targetUnitId: hostId,
      cause,
      dismountDamage,
    }),
  );
}

/** A squad that lands in water drowns (MovePathHandler.java:1739-1747). */
function drown<Log extends ICombatLog>(session: Log, squadId: string): Log {
  const { phase, turn } = session.currentState;
  return appendUnitDestroyedEvent(session, {
    turn,
    phase,
    unitId: squadId,
    cause: 'damage',
  });
}

/**
 * The squad comes off a host that jumped hard: each living trooper takes one
 * point per jump MP used, or all drown in water.
 */
export function dislodgeByJump<Log extends ICombatLog>(
  session: Log,
  squadId: string,
  input: { readonly jumpMpUsed: number; readonly intoWater: boolean },
): Log {
  let current = appendSwarmEnd(
    session,
    squadId,
    'host_jumped',
    input.intoWater ? 0 : input.jumpMpUsed,
  );
  if (input.intoWater) return drown(current, squadId);
  for (const location of livingTroopers(current, squadId)) {
    current = hitTrooper(current, squadId, location, input.jumpMpUsed);
  }
  return current;
}

/**
 * A falling host throws its squad off: one 2D6 hit on a random trooper, or all
 * drown in water. Rolls nothing when no squad is attached.
 */
export function dislodgeByFall<Log extends ICombatLog>(
  session: Log,
  hostId: string,
  input: { readonly d6Roller: D6Roller; readonly waterDepth: number },
): Log {
  const squadId = session.currentState.units[hostId]?.swarmedByUnitId;
  if (squadId === undefined) return session;
  if (input.waterDepth > 0) {
    return drown(appendSwarmEnd(session, squadId, 'host_fell'), squadId);
  }
  const damage = input.d6Roller() + input.d6Roller();
  const current = appendSwarmEnd(session, squadId, 'host_fell', damage);
  const alive = livingTroopers(current, squadId);
  return alive.length === 0
    ? current
    : hitTrooper(current, squadId, rollTrooper(alive, input.d6Roller), damage);
}
