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
import { thinAirDamage } from '../hullBreach';
import { platoonCasualties } from '../infantry/platoonDamage';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from '../infantry/smallUnitLocations';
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
  hit: number,
): Log {
  const squad = session.currentState.units[squadId];
  if (!squad || hit <= 0) return session;
  const damage = thinAirDamage(squad, hit);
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

/**
 * Points on a shaken-off platoon, not doubled for open ground
 * (TWGameManager.java:25140, SwarmShakeOffHandler.java).
 */
function hitPlatoon<Log extends ICombatLog>(
  session: Log,
  platoonId: string,
  points: number,
): Log {
  const unit = session.currentState.units[platoonId];
  if (unit?.combatState?.kind !== 'platoon') return session;
  const alive = unit.structure[PLATOON_LOCATION] ?? 0;
  const losses = Math.min(
    alive,
    platoonCasualties({
      points,
      inOpen: false,
      damageDivisor: unit.combatState.state.damageDivisor,
      areaEffect: false,
    }),
  );
  if (losses <= 0) return session;
  const { phase, turn } = session.currentState;
  const current = appendEvent(
    session,
    createDamageAppliedEvent({
      gameId: session.id,
      sequence: session.events.length,
      turn,
      phase,
      unitId: platoonId,
      location: PLATOON_LOCATION,
      damage: losses,
      armorRemaining: 0,
      structureRemaining: alive - losses,
      locationDestroyed: losses === alive,
    }),
  );
  return losses === alive
    ? appendUnitDestroyedEvent(current, {
        turn,
        phase,
        unitId: platoonId,
        cause: 'damage',
      })
    : current;
}

const isPlatoon = (session: ICombatLog, unitId: string): boolean =>
  session.currentState.units[unitId]?.combatState?.kind === 'platoon';

const rollDice = (count: number, d6Roller: D6Roller): number =>
  Array.from({ length: count }, () => d6Roller()).reduce(
    (sum, die) => sum + die,
    0,
  );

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

interface IDislodge {
  /** What each living trooper of a squad takes; a platoon takes 3D6. */
  readonly trooperDamage: number;
  readonly intoWater: boolean;
  /** Infantry that can fly clear take nothing. */
  readonly unharmed?: boolean;
  readonly d6Roller: D6Roller;
}

/** The squad comes off its host and takes the damage, or drowns in water. */
function dislodge<Log extends ICombatLog>(
  session: Log,
  squadId: string,
  cause: ISwarmDismountedPayload['cause'],
  input: IDislodge,
): Log {
  const platoon = isPlatoon(session, squadId);
  const damage =
    input.intoWater || input.unharmed
      ? 0
      : platoon
        ? rollDice(3, input.d6Roller)
        : input.trooperDamage;
  let current = appendSwarmEnd(session, squadId, cause, damage);
  if (input.intoWater) return drown(current, squadId);
  if (platoon) return hitPlatoon(current, squadId, damage);
  for (const location of livingTroopers(current, squadId)) {
    current = hitTrooper(current, squadId, location, damage);
  }
  return current;
}

/**
 * The squad comes off a host that jumped hard: each living trooper takes one
 * point per jump MP used, a platoon takes 3D6, or all drown in water.
 */
export function dislodgeByJump<Log extends ICombatLog>(
  session: Log,
  squadId: string,
  input: {
    readonly jumpMpUsed: number;
    readonly intoWater: boolean;
    readonly d6Roller: D6Roller;
  },
): Log {
  return dislodge(session, squadId, 'host_jumped', {
    ...input,
    trooperDamage: input.jumpMpUsed,
  });
}

/** A vehicle's driving shakes the squad off (`swarmShakeOff.ts`). */
export function dislodgeByShakeOff<Log extends ICombatLog>(
  session: Log,
  squadId: string,
  input: IDislodge,
): Log {
  return dislodge(session, squadId, 'dismount_roll', input);
}

/**
 * A falling host throws its squad off: one 2D6 hit on a random trooper or on
 * the platoon, or all drown in water. Rolls nothing when nothing is attached.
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
  const damage = rollDice(2, input.d6Roller);
  const current = appendSwarmEnd(session, squadId, 'host_fell', damage);
  if (isPlatoon(current, squadId)) return hitPlatoon(current, squadId, damage);
  const alive = livingTroopers(current, squadId);
  return alive.length === 0
    ? current
    : hitTrooper(current, squadId, rollTrooper(alive, input.d6Roller), damage);
}
