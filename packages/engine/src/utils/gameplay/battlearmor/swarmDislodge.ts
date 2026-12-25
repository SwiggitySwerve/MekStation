/**
 * A swarming squad thrown off its host, and what that costs it (MegaMek
 * 48fcb2f64, SwarmShakeOffHandler.java; TWGameManager.java:25036-25110).
 */

import type { IGameUnit, ISwarmDismountedPayload } from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType } from '@/types/gameplay';
import { SquadMotionType } from '@/types/unit/BaseUnitInterfaces';

import type { D6Roller } from '../diceTypes';

import {
  createDamageAppliedEvent,
  createSwarmDismountedEvent,
} from '../gameEvents';
import { createEventBase } from '../gameEvents/base';
import { appendUnitDestroyedEvent } from '../gameSessionAttackResolutionHelpers';
import { appendEvent } from '../gameSessionEvents';
import { rollTrooper } from '../gameSessionSmallUnitResolution';
import { platoonCasualties } from '../infantry/platoonDamage';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from '../infantry/smallUnitLocations';
import { hasSPA } from '../spaModifiers/canonicalize';
import { thinAirDamage } from '../thinAir';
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
export function hitTrooper<Log extends ICombatLog>(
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
  /** Named by the caller when the link is already cut. */
  hostId = swarmHostId(session.currentState.units[squadId]),
): Log {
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
 * Points on a platoon, not doubled for open ground: one shaken off its host
 * (TWGameManager.java:25140, SwarmShakeOffHandler.java), or one the air itself
 * wears down, to which the air adds nothing more.
 */
export function hitPlatoon<Log extends ICombatLog>(
  session: Log,
  platoonId: string,
  points: number,
  d6Roller: D6Roller,
  byAir = false,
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
      air: { unit, gas: byAir, d6Roller },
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

/** A platoon goes under with its host (TWGameManager.java:8786-8805). */
export function drownSwarmer<Log extends ICombatLog>(
  session: Log,
  platoonId: string,
): Log {
  return drown(
    appendSwarmEnd(session, platoonId, 'host_in_deep_water'),
    platoonId,
  );
}

interface IDislodge {
  /** What each living trooper of a squad takes; a platoon takes 3D6. */
  readonly trooperDamage: number;
  readonly intoWater: boolean;
  /** Infantry that can fly clear take nothing. */
  readonly unharmed?: boolean;
  /** The host, when its destruction has already cut the link. */
  readonly hostId?: string;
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
  let current = appendSwarmEnd(session, squadId, cause, damage, input.hostId);
  if (input.intoWater) return drown(current, squadId);
  if (platoon) return hitPlatoon(current, squadId, damage, input.d6Roller);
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
 * Infantry that jump or fly take nothing from a flyer they come off in the air
 * (SwarmShakeOffHandler.java:97-102).
 */
export function swarmerFlies(unit: IGameUnit | undefined): boolean {
  return (
    unit?.battleArmorInit?.flies === true ||
    unit?.battleArmorInit?.motion === 'vtol' ||
    unit?.infantryInit?.motionType === SquadMotionType.VTOL ||
    (unit?.infantryInit !== undefined &&
      (unit.infantryInit.movement.jumpMP > 0 ||
        hasSPA(unit.abilities ?? [], 'pl_flight')))
  );
}

/**
 * A VTOL or WiGE destroyed in the air drops whoever swarmed it: a platoon
 * takes 3D6, each trooper of a squad the flyer's height, those who fly nothing
 * (TWGameManager.java:24055-24075, SwarmShakeOffHandler.java). A crash lands
 * the flyer before it destroys it, so its riders take nothing here. The
 * destruction has already cut the swarm link: `before` names the riders, and
 * `after` is that battle with more of it resolved.
 */
export function dislodgeFromDownedFlyers<Log extends ICombatLog>(
  before: Pick<ICombatLog, 'currentState' | 'events'>,
  after: Log,
  d6Roller: D6Roller,
  /** Who flies, for a log without a roster. */
  flies: (squadId: string) => boolean = (squadId) =>
    swarmerFlies(after.units?.find(({ id }) => id === squadId)),
): Log {
  let current = after;
  for (const [hostId, host] of Object.entries(before.currentState.units)) {
    const squadId = host.swarmedByUnitId;
    const downed = current.currentState.units[hostId];
    if (
      squadId === undefined ||
      host.destroyed ||
      !downed?.destroyed ||
      downed.combatState?.kind !== 'vehicle'
    ) {
      continue;
    }
    const height = downed.combatState.state.altitude ?? 0;
    const squad = current.currentState.units[squadId];
    const gone = current.events
      .slice(before.events.length)
      .some(
        (event) =>
          event.type === GameEventType.SwarmDismounted &&
          (event.payload as ISwarmDismountedPayload).unitId === squadId,
      );
    if (height <= 0 || !squad || squad.destroyed || gone) continue;
    current = dislodge(current, squadId, 'target_destroyed', {
      hostId,
      trooperDamage: height,
      intoWater: false,
      unharmed: flies(squadId),
      d6Roller,
    });
  }
  return current;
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
  if (isPlatoon(current, squadId))
    return hitPlatoon(current, squadId, damage, input.d6Roller);
  const alive = livingTroopers(current, squadId);
  return alive.length === 0
    ? current
    : hitTrooper(current, squadId, rollTrooper(alive, input.d6Roller), damage);
}
