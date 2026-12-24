/**
 * Explosive suicide implants of platoons and squads (MegaMek 48fcb2f64). The
 * detonation is ordered in the weapon phase (`unitOrders.ts`) and goes off
 * before that phase's fire (TWPhaseEndManager.java:193-199). Implanted
 * platoons also take enemies with each hit that kills troopers.
 */
import {
  FiringArc,
  GameEventType,
  GamePhase,
  type ICombatLog,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IHexCoordinate,
  type IHexGrid,
  type ITrooperKilledPayload,
  type IUnitGameState,
  type IUnitOrderGivenPayload,
} from '@/types/gameplay';
import { entryAt } from '@/utils/indexed';

import type { D6Roller } from './diceTypes';

import { computeBuildingDamageTerrainChange } from './damageableCover';
import { createDamageAppliedEvent } from './gameEvents';
import { createEventBase } from './gameEvents/base';
import { createTerrainChangedEvent } from './gameEvents/status';
import { appendUnitDestroyedEvent } from './gameSessionAttackResolutionHelpers';
import { appendEvent } from './gameSessionEvents';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
} from './gameSessionPhysicalLocationDamage';
import { coordToKey } from './hexMath';
import { determineHitLocation } from './hitLocation';
import { carriesSuicideImplants } from './infantry/identity';
import {
  PLATOON_LOCATION,
  trooperIndexOf,
} from './infantry/smallUnitLocations';
import {
  hasNativeHitTable,
  resolveNativeMeleeHitEvents,
} from './nativeAttackHitEvents';
import { effectiveSessionGrid } from './sessionTerrain';

interface IImplantDice {
  readonly d6Roller: D6Roller;
  readonly grid?: IHexGrid;
}

/** SuicideImplantsAttackAction.java:65,99-101. */
const implantDamage = (troopers: number): number => Math.round(troopers * 0.57);

/** Every other unit in the hex of `sourceId`, friend or foe. */
function sharingHex(
  log: ICombatLog,
  sourceId: string,
  at = entryAt(log.currentState.units, sourceId).position,
): IUnitGameState[] {
  const hex = coordToKey(at);
  return Object.values(log.currentState.units).filter(
    (unit) =>
      unit.id !== sourceId &&
      !unit.destroyed &&
      !unit.hasRetreated &&
      coordToKey(unit.position) === hex,
  );
}

/** One blow from the front (TWGameManager resolveConventionalInfantrySuicide). */
function strike<Log extends ICombatLog>(
  log: Log,
  sourceId: string,
  targetId: string,
  damage: number,
  { d6Roller, grid }: IImplantDice,
): Log {
  const target = entryAt(log.currentState.units, targetId);
  if (target.destroyed) return log;
  const { turn, phase } = log.currentState;
  if (hasNativeHitTable(target)) {
    const events = resolveNativeMeleeHitEvents({
      gameId: log.id,
      turn,
      phase,
      history: log.events,
      roster: log.units,
      attackerId: sourceId,
      attackerPosition: target.position,
      fromFront: true,
      targetState: target,
      damage,
      hitArc: FiringArc.Front,
      d6Roller,
      grid,
    });
    return (events ?? []).reduce<Log>(appendEvent, log);
  }
  const { location } = determineHitLocation(FiringArc.Front, d6Roller, {
    isTripod: target.isTripod,
  });
  return appendPhysicalLocationDamage({
    session: log,
    turn,
    phase,
    unitId: targetId,
    sourceUnitId: sourceId,
    d6Roller,
    damageResult: resolvePhysicalLocationDamage(
      log,
      target,
      location,
      damage,
      d6Roller,
    ),
  });
}

/** Record every trooper of the unit dead, and the unit with them. */
function removeTroopers<Log extends ICombatLog>(log: Log, unitId: string): Log {
  const unit = entryAt(log.currentState.units, unitId);
  const { turn, phase } = log.currentState;
  const platoon = unit.combatState?.kind === 'platoon';
  const alive = Object.entries(unit.structure).filter(
    ([location, points]) =>
      points > 0 &&
      (location === PLATOON_LOCATION || trooperIndexOf(location) !== undefined),
  );
  let next = log;
  for (const [index, [location, points]] of alive.entries()) {
    next = appendEvent(
      next,
      createDamageAppliedEvent({
        gameId: next.id,
        sequence: next.events.length,
        turn,
        phase,
        unitId,
        sourceUnitId: unitId,
        location,
        damage: platoon ? points : (unit.armor[location] ?? 0) + points,
        armorRemaining: 0,
        structureRemaining: 0,
        locationDestroyed: true,
      }),
    );
    if (platoon) continue;
    const killed: ITrooperKilledPayload = {
      unitId,
      trooperIndex: trooperIndexOf(location) ?? 0,
      survivingTroopers: alive.length - index - 1,
    };
    next = appendEvent(next, {
      ...createEventBase(
        next.id,
        next.events.length,
        GameEventType.TrooperKilled,
        turn,
        phase,
        unitId,
      ),
      payload: killed,
    });
  }
  return appendUnitDestroyedEvent(next, {
    turn,
    phase,
    unitId,
    cause: 'damage',
  });
}

/**
 * Set off this turn's ordered detonations. A platoon does 0.57 damage for each
 * trooper it had when the phase's resolution began to every unit in its hex and
 * half its troopers to a building there; a squad only kills its own
 * (SuicideImplantsAttackAction.java:54-58,146-148). MegaMek lets a player set
 * off part of a unit; here every trooper goes.
 */
export function resolveDetonations<Log extends ICombatLog>(
  log: Log,
  dice: IImplantDice,
): Log {
  const { turn } = log.currentState;
  const ordered = log.events.flatMap((event) => {
    if (event.type !== GameEventType.UnitOrderGiven || event.turn !== turn)
      return [];
    const { unitId, order } = event.payload as IUnitOrderGivenPayload;
    if (order !== 'detonate' || event.phase !== GamePhase.WeaponAttack)
      return [];
    const unit = entryAt(log.currentState.units, unitId);
    return [{ unitId, troopers: unit.structure[PLATOON_LOCATION] ?? 0 }];
  });

  let next = log;
  for (const { unitId, troopers } of ordered) {
    const unit = entryAt(next.currentState.units, unitId);
    if (unit.destroyed) continue;
    const damage = implantDamage(troopers);
    if (unit.combatState?.kind === 'platoon' && damage > 0) {
      for (const { id } of sharingHex(next, unitId))
        next = strike(next, unitId, id, damage, dice);
      const board = effectiveSessionGrid(next, dice.grid);
      const building =
        board &&
        computeBuildingDamageTerrainChange({
          grid: board,
          coord: unit.position,
          damage: Math.floor(troopers / 2),
          attackerId: unitId,
        });
      if (building)
        next = appendEvent(
          next,
          createTerrainChangedEvent(
            next.id,
            next.events.length,
            turn,
            next.currentState.phase,
            building,
          ),
        );
    }
    next = removeTroopers(next, unitId);
  }
  return next;
}

/** The hits among `events` that killed troopers of an implanted platoon. */
export function implantedLosses(
  units: Readonly<Record<string, IUnitGameState>>,
  events: readonly IGameEvent[],
): readonly IDamageAppliedPayload[] {
  return events.flatMap((event) => {
    if (event.type !== GameEventType.DamageApplied) return [];
    const payload = event.payload as IDamageAppliedPayload;
    const unit = units[payload.unitId];
    return unit?.combatState?.kind === 'platoon' &&
      carriesSuicideImplants(unit) &&
      // A detonation's own dead do not set off a second blast.
      payload.sourceUnitId !== payload.unitId
      ? [payload]
      : [];
  });
}

/**
 * Each hit in `events` that killed troopers of an implanted platoon does 0.57
 * damage a dead trooper to every enemy in its hex (TWDamageManager.java:
 * 2739-2825). Damage this appends sets off no further blast.
 */
export function appendImplantReactions<Log extends ICombatLog>(
  log: Log,
  events: readonly IGameEvent[],
  dice: IImplantDice,
): Log {
  return implantedLosses(log.currentState.units, events).reduce(
    (next, { unitId, damage }) => blastEnemies(next, unitId, damage, dice),
    log,
  );
}

/** What `dead` troopers of an implanted platoon do to the enemies around. */
function blastEnemies<Log extends ICombatLog>(
  log: Log,
  platoonId: string,
  dead: number,
  dice: IImplantDice,
  at?: IHexCoordinate,
): Log {
  const { side } = entryAt(log.currentState.units, platoonId);
  const damage = implantDamage(dead);
  if (damage <= 0) return log;
  return sharingHex(log, platoonId, at)
    .filter((unit) => unit.side !== side)
    .reduce((next, { id }) => strike(next, platoonId, id, damage, dice), log);
}

/**
 * The same for the troopers a mine in `at` killed: a mine's victim is its own
 * source, which `implantedLosses` takes for a detonation.
 */
export function appendMineImplantReaction<Log extends ICombatLog>(
  log: Log,
  blow: readonly IGameEvent[],
  dice: IImplantDice,
  at: IHexCoordinate,
): Log {
  return blow.reduce((next, event) => {
    if (event.type !== GameEventType.DamageApplied) return next;
    const { unitId, damage } = event.payload as IDamageAppliedPayload;
    const unit = entryAt(next.currentState.units, unitId);
    return unit.combatState?.kind === 'platoon' && carriesSuicideImplants(unit)
      ? blastEnemies(next, unitId, damage, dice, at)
      : next;
  }, log);
}
