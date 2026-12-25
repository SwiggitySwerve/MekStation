/**
 * Explosive suicide implants of platoons, squads and crews (MegaMek 48fcb2f64;
 * `crewImplants.ts` has what a crew's do to its own unit). The detonation is
 * ordered in the weapon phase (`unitOrders.ts`) and goes off before that phase's fire (TWPhaseEndManager.java:193-199). Implanted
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
import type { IOrderLog } from './orderLog';

import { appendCrewKilledByImplants, detonateCrew } from './crewImplants';
import { computeStructureDamageTerrainChange } from './damageableCover';
import { structureIn } from './demolitionCharges';
import { createDamageAppliedEvent } from './gameEvents';
import { createEventBase } from './gameEvents/base';
import { createTerrainChangedEvent } from './gameEvents/status';
import { appendEvent } from './gameSessionEvents';
import {
  appendPhysicalLocationDamage,
  resolvePhysicalLocationDamage,
} from './gameSessionPhysicalLocationDamage';
import { coordToKey } from './hexMath';
import { determineHitLocation } from './hitLocation';
import {
  carriesSuicideImplants,
  isDetonationOrder,
  isSmallUnit,
} from './infantry/identity';
import {
  livingTrooperLocations,
  livingTroopers,
  mostDetonating,
  trooperIndexOf,
} from './infantry/smallUnitLocations';
import {
  hasNativeHitTable,
  resolveNativeMeleeHitEvents,
} from './nativeAttackHitEvents';
import { effectiveSessionGrid } from './sessionTerrain';

/** What setting off a unit's suicide implants reaches. */
export interface IDetonation {
  readonly kind: NonNullable<IUnitGameState['combatState']>['kind'] | 'mek';
  /** The most that may go; 1 for a crew. */
  readonly troopers: number;
  /** The other units the blast reaches, friend or foe. */
  readonly unitIds: readonly string[];
  /** What stands there and is damaged. */
  readonly structure: ReturnType<typeof structureIn>;
}

interface IImplantDice {
  readonly d6Roller: D6Roller;
  readonly grid?: IHexGrid;
}

/** SuicideImplantsAttackAction.java:65,99-101. */
export const implantDamage = (troopers: number): number =>
  Math.round(troopers * 0.57);

/** Every other unit in the hex of `sourceId`, friend or foe. */
function sharingHex(
  log: Pick<ICombatLog, 'currentState'>,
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

/**
 * Record `dead` troopers of the unit dead, a squad's highest numbers first to
 * go, and the unit with them when none is left (TWGameManager.java:14105-14155).
 */
function removeTroopers<Log extends ICombatLog>(
  log: Log,
  unitId: string,
  dead: number,
): Log {
  const unit = entryAt(log.currentState.units, unitId);
  const { turn, phase } = log.currentState;
  const platoon = unit.combatState?.kind === 'platoon';
  const alive = livingTrooperLocations(unit.structure);
  const survivors = Math.max(0, livingTroopers(unit.structure) - dead);
  const hit = platoon ? alive : alive.slice(survivors);
  let next = log;
  for (const [index, [location, points]] of hit.entries()) {
    const left = platoon ? survivors : 0;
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
        damage: platoon ? points - left : (unit.armor[location] ?? 0) + points,
        armorRemaining: 0,
        structureRemaining: left,
        locationDestroyed: left === 0,
      }),
    );
    if (platoon) continue;
    const killed: ITrooperKilledPayload = {
      unitId,
      trooperIndex: trooperIndexOf(location) ?? 0,
      survivingTroopers: survivors + hit.length - index - 1,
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
  // Nobody lives through their own implant, the leader included.
  return survivors > 0 ? next : appendCrewKilledByImplants(next, unitId);
}

/** What `resolveDetonations` would do for the unit, for the player to read. */
export function detonationForecast(
  log: IOrderLog,
  unitId: string,
): IDetonation {
  const unit = entryAt(log.currentState.units, unitId);
  const kind = unit.combatState?.kind ?? 'mek';
  const blast = kind === 'platoon';
  return {
    kind,
    troopers: mostDetonating(unit),
    unitIds: blast ? sharingHex(log, unitId).map(({ id }) => id) : [],
    structure: blast ? structureIn(log, unit.position) : undefined,
  };
}

/**
 * Set off this turn's ordered detonations, of as many troopers as the order
 * says. A platoon does 0.57 damage a trooper to every unit in its hex and half
 * their number to a building or bridge there; a squad only kills its own
 * (SuicideImplantsAttackAction.java:54-58,146-148), and a crew itself.
 */
export function resolveDetonations<Log extends ICombatLog>(
  log: Log,
  dice: IImplantDice,
): Log {
  const { turn } = log.currentState;
  const ordered = log.events.flatMap((event) => {
    if (event.type !== GameEventType.UnitOrderGiven || event.turn !== turn)
      return [];
    const { unitId, order, troopers } = event.payload as IUnitOrderGivenPayload;
    if (!isDetonationOrder(order) || event.phase !== GamePhase.WeaponAttack)
      return [];
    const alive = livingTroopers(
      entryAt(log.currentState.units, unitId).structure,
    );
    return [
      {
        unitId,
        // Recorded before the order took a number.
        troopers:
          order === 'detonate-half'
            ? Math.floor(alive / 2)
            : Math.min(troopers ?? alive, alive),
      },
    ];
  });

  let next = log;
  for (const { unitId, troopers } of ordered) {
    const unit = entryAt(next.currentState.units, unitId);
    if (unit.destroyed) continue;
    if (!isSmallUnit(unit)) {
      next = detonateCrew(next, unit, dice.d6Roller);
      continue;
    }
    const damage = implantDamage(troopers);
    if (unit.combatState?.kind === 'platoon' && damage > 0) {
      for (const { id } of sharingHex(next, unitId))
        next = strike(next, unitId, id, damage, dice);
      const board = effectiveSessionGrid(next, dice.grid);
      const building =
        board &&
        computeStructureDamageTerrainChange({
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
    next = removeTroopers(next, unitId, troopers);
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
