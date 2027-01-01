/**
 * What harms the units in a building hex: an attack on the building itself,
 * which reaches the infantry inside, and its collapse. Rules and limits:
 * buildingOccupants.RULES.md. MegaMek 48fcb2f64a1b.
 */
import type {
  IGameEvent,
  IHexCoordinate,
  IHexGrid,
  ITerrainChangedPayload,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { FiringArc, GameEventType, GamePhase } from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import {
  firedThroughOneBuilding,
  floorOf,
  isInside,
  phaseStartTerrain,
  shareReachingInside,
  standingBuildingOf,
} from './buildingShelter';
import { isStandingBridge } from './damageableCover';
import { struckInGroupsEvents } from './fallOnUnit';
import { appendEvent } from './gameSessionEvents';
import { coordToKey } from './hexMath';
import {
  platoonCasualties,
  platoonDamagePoints,
} from './infantry/platoonDamage';
import { damageGroups } from './infantry/platoonFire';
import {
  InfantryDamageClass,
  infantryDamageClassFor,
} from './infantry/weaponDamageClass';
import { resolveNativeMeleeHitEvents } from './nativeAttackHitEvents';
import { fallWithBridge, levelAtBridge } from './structureFall';
import { terrainFeaturesFromString } from './terrainEncoding';
import { getUnitLifecycle } from './unitOperability';

/** Battle armor and 'Mechs and vehicles take such damage five points at a time. */
const GROUP = 5;

function unitsIn(
  log: ICombatLog,
  hex: IHexCoordinate,
): readonly IUnitGameState[] {
  const key = coordToKey(hex);
  return Object.values(log.currentState.units).filter(
    (unit) =>
      coordToKey(unit.position) === key &&
      getUnitLifecycle(unit).standing.kind === 'onField',
  );
}

/**
 * Damage in groups to infantry in a building. A building is not open ground, so
 * a platoon's losses are never doubled for it, standing or fallen.
 */
export function strikeInfantry<Log extends ICombatLog>(
  log: Log,
  blow: {
    readonly targetId: string;
    readonly sourceId: string;
    readonly groups: readonly number[];
  },
  d6Roller: D6Roller,
  grid: IHexGrid | undefined,
): Log {
  let next = log;
  for (const damage of blow.groups) {
    const target = next.currentState.units[blow.targetId];
    if (!target || target.destroyed) break;
    const events = resolveNativeMeleeHitEvents({
      gameId: next.id,
      turn: next.currentState.turn,
      phase: next.currentState.phase,
      history: next.events,
      roster: next.units,
      attackerId: blow.sourceId,
      attackerPosition: target.position,
      targetState: target,
      damage,
      hitArc: FiringArc.Front,
      fromFront: true,
      d6Roller,
      grid,
      // No open-ground doubling; the air still counts (TWDamageManager.java:
      // 2444-2475).
      indoors: true,
    });
    next = (events ?? []).reduce(appendEvent, next);
  }
  return next;
}

/** An attack on the building in `hex`, as it was before the attack. */
export interface IAttackOnBuilding {
  readonly hex: IHexCoordinate;
  readonly attackerId: string;
  readonly damage: number;
  readonly weaponId: string;
  readonly weaponName: string;
  /** The board before the attack, which may bring the building down. */
  readonly board: IHexGrid;
  /** A unit forcing its way in, which always counts as an attack from outside. */
  readonly breaksIn?: true;
}

/**
 * The damage in groups that `unit` takes of an attack on the building in its
 * hex: the building class's share, for infantry inside it only. Battle armor
 * takes it in groups of 5; a platoon by the weapon's row of TW p. 216, with
 * burst fire as direct fire. Nothing for a shooter in the same building
 * (IBuilding.java:366-371, WeaponHandler.java:1917-1920). A building that a shot
 * of this phase broke stands until the phase ends, but one broken by a move
 * falls at once.
 */
function groupsReaching(
  log: ICombatLog,
  attack: IAttackOnBuilding,
  unit: IUnitGameState,
  d6Roller: D6Roller,
): readonly number[] {
  const { hex, attackerId, board } = attack;
  const { phase, turn, units } = log.currentState;
  const scene = { events: log.events, turn, phase, board };
  const building = standingBuildingOf(
    phase === GamePhase.Movement
      ? board.hexes.get(coordToKey(hex))?.terrain
      : phaseStartTerrain(scene, hex),
  );
  const attacker = units[attackerId];
  if (!building || !isInside(unit, building.level)) return [];
  if (
    attacker &&
    !attack.breaksIn &&
    firedThroughOneBuilding(scene, attacker, hex)
  )
    return [];
  const share = Math.round(
    attack.damage *
      shareReachingInside(log.events, hex, building.constructionFactor),
  );
  const combat = unit.combatState;
  if (combat?.kind === 'squad')
    return combat.state.swarmingUnitId ? [] : damageGroups(share, GROUP);
  if (combat?.kind !== 'platoon' || share <= 0) return [];
  const damageClass = infantryDamageClassFor({
    weaponId: attack.weaponId,
    weaponName: attack.weaponName.replace(/\s*\(\d+\)$/, ''),
  });
  return [
    platoonDamagePoints({
      damage: share,
      damageClass: damageClass.startsWith('burst')
        ? InfantryDamageClass.DirectFire
        : damageClass,
      mechanized: combat.state.mechanized,
      attackerIsConventionalInfantry: false,
      d6Roller,
    }),
  ];
}

/**
 * What an attack on the building does to `unit` inside it on average: points to
 * a squad, troopers to a platoon.
 */
export function averageHarmInside(
  log: ICombatLog,
  attack: IAttackOnBuilding,
  unit: IUnitGameState,
): number {
  return averageLosses(
    unit,
    groupsReaching(log, attack, unit, () => 3.5).reduce(
      (sum, group) => sum + group,
      0,
    ),
  );
}

/** Damage to infantry in a building: troopers of a platoon, or a squad's points. */
function averageLosses(unit: IUnitGameState, points: number): number {
  return unit.combatState?.kind === 'platoon'
    ? Math.min(
        unit.combatState.state.survivingTroopers,
        platoonCasualties({
          points,
          inOpen: false,
          damageDivisor: unit.combatState.state.damageDivisor,
          areaEffect: false,
          air: { unit, d6Roller: () => 3.5 },
        }),
      )
    : points;
}

/**
 * Every infantry unit inside takes its share of an attack on the building, each
 * in full (BuildingOccupantDamageHandler.java:88-200).
 */
export function harmInfantryInBuilding<Log extends ICombatLog>(
  log: Log,
  attack: IAttackOnBuilding,
  d6Roller: D6Roller,
): Log {
  let next = log;
  for (const unit of unitsIn(log, attack.hex)) {
    const groups = groupsReaching(log, attack, unit, d6Roller);
    if (groups.length === 0) continue;
    next = strikeInfantry(
      next,
      { targetId: unit.id, sourceId: attack.attackerId, groups },
      d6Roller,
      attack.board,
    );
  }
  return next;
}

/** A hex whose building or bridge the events since `since` brought down. */
interface ICollapse {
  readonly hex: IHexCoordinate;
  readonly constructionFactor: number;
  /** The floors of the building, or the level of the bridge. */
  readonly floors: number;
  readonly bridge?: true;
}

/**
 * The buildings and bridges that stood before the event at index `since` and are gone
 * after the last one, each with the factor it had then.
 */
export function collapsedSince(
  events: readonly IGameEvent[],
  since: number,
): readonly ICollapse[] {
  const hexes = new Map<
    string,
    { first: ITerrainChangedPayload; last: ITerrainChangedPayload }
  >();
  for (const event of events.slice(since)) {
    if (event.type !== GameEventType.TerrainChanged) continue;
    const payload = event.payload as ITerrainChangedPayload;
    const key = coordToKey(payload.hex);
    hexes.set(key, {
      first: hexes.get(key)?.first ?? payload,
      last: payload,
    });
  }
  return Array.from(hexes.values()).flatMap(({ first, last }) => {
    return [standingBuildingOf, standingBridgeOf].flatMap((standingOf) => {
      const lost = standingOf(first.previousTerrain);
      return lost && !standingOf(last.terrain)
        ? [
            {
              hex: first.hex,
              constructionFactor: lost.constructionFactor,
              floors: lost.level,
              ...(standingOf === standingBridgeOf && { bridge: true as const }),
            },
          ]
        : [];
    });
  });
}

/**
 * What a building that came down does to `unit` in its hex, before infantry's
 * multiples: a tenth of its factor times the floors above the unit, rounded up.
 */
export function collapseDamage(
  unit: IUnitGameState,
  { constructionFactor, floors }: Omit<ICollapse, 'hex'>,
  elevation = floorOf(unit),
): number {
  if (unit.isAirborne || elevation > floors) return 0;
  // A unit on the roof counts as on the top floor.
  const floor = elevation === floors ? floors - 1 : elevation;
  return Math.ceil((constructionFactor * (floors - floor)) / 10);
}

/** Infantry's multiple of the damage of a building that falls on it. */
const infantryMultiple = (combat: IUnitGameState['combatState']): number =>
  combat?.kind === 'platoon' && !combat.state.mechanized ? 3 : 2;

/** What infantry inside loses on average when the building comes down. */
export function averageCollapseHarm(
  unit: IUnitGameState,
  building: Omit<ICollapse, 'hex'>,
): number {
  const combat = unit.combatState;
  if (combat?.kind === 'squad' && combat.state.swarmingUnitId) return 0;
  return averageLosses(
    unit,
    collapseDamage(unit, building) * infantryMultiple(combat),
  );
}

function standingBridgeOf(terrain: string | undefined) {
  return terrainFeaturesFromString(terrain ?? '').find(isStandingBridge);
}

/** One unit under a building that came down. */
function crush<Log extends ICombatLog>(
  log: Log,
  unit: IUnitGameState,
  collapse: ICollapse,
  d6Roller: D6Roller,
  grid: IHexGrid | undefined,
  elevation: number,
): Log {
  const combat = unit.combatState;
  const base = collapseDamage(unit, collapse, elevation);
  if (base <= 0) return log;

  const blow = { targetId: unit.id, sourceId: unit.id };
  if (combat?.kind === 'platoon') {
    const damage = base * infantryMultiple(combat);
    return strikeInfantry(log, { ...blow, groups: [damage] }, d6Roller, grid);
  }
  if (combat?.kind === 'squad') {
    if (combat.state.swarmingUnitId) return log;
    return strikeInfantry(
      log,
      { ...blow, groups: damageGroups(base * infantryMultiple(combat), GROUP) },
      d6Roller,
      grid,
    );
  }
  const groups =
    !combat || combat.kind === 'vehicle' ? damageGroups(base, GROUP) : [base];
  return struckInGroupsEvents(
    log,
    {
      ...blow,
      groups,
      arc: FiringArc.Front,
      fromFront: true,
      table: elevation === collapse.floors ? 'normal' : 'punch',
    },
    { d6Roller, grid },
  ).reduce(appendEvent, log);
}

/**
 * A building or bridge down on everyone in its hex, the highest unit first.
 * Whoever was on the bridge then falls. `passing` is
 * a unit on its way through, whose state already stands where its order ends, or
 * with `onRoof` one that just landed on it.
 */
export function fallOnUnitsIn<Log extends ICombatLog>(
  log: Log,
  collapse: ICollapse,
  options: {
    readonly d6Roller: D6Roller;
    readonly grid: IHexGrid | undefined;
    readonly passing?: string;
    readonly onRoof?: true;
  },
): Log {
  const { d6Roller, grid, passing } = options;
  const elevationOf = (unit: IUnitGameState): number => {
    if (collapse.bridge) return levelAtBridge(unit, collapse.floors);
    return options.onRoof && unit.id === passing
      ? collapse.floors
      : floorOf(unit);
  };
  const mover = passing ? log.currentState.units[passing] : undefined;
  const inHex = [
    ...unitsIn(log, collapse.hex).filter(({ id }) => id !== passing),
    ...(mover ? [mover] : []),
  ].sort((a, b) => elevationOf(b) - elevationOf(a));
  let next = log;
  for (const { id } of inHex) {
    const unit = next.currentState.units[id];
    if (!unit || unit.destroyed) continue;
    const elevation = elevationOf(unit);
    next = crush(next, unit, collapse, d6Roller, grid, elevation);
    if (collapse.bridge && elevation === collapse.floors)
      next = fallWithBridge(
        next,
        id,
        {
          hex: collapse.hex,
          height: collapse.floors,
          damage: collapseDamage(unit, collapse, elevation),
        },
        { d6Roller, grid },
      );
  }
  return next;
}

/**
 * Bring down every building and bridge lost since the event at index `since`: each unit in
 * the hex, in it or on its roof, takes a tenth of the factor the building had,
 * times the floors above the unit, rounded up, doubled for battle armor and
 * mechanized infantry and tripled for other infantry, the highest unit first
 * (BuildingCollapseHandler.java:309-478). Damage goes in groups of 5 on a
 * 'Mech, vehicle or squad, from the front, on the punch table below the roof.
 * Without a lost building nothing is rolled or appended. Call it once for each
 * stretch of events, when the phase that damaged the building is over
 * (TWPhaseEndManager.java:155-303, FireProcessor.java:133-139).
 */
export function collapseBuildings<Log extends ICombatLog>(
  log: Log,
  since: number,
  d6Roller: D6Roller,
  grid: IHexGrid | undefined,
): Log {
  let next = log;
  for (const collapse of collapsedSince(log.events, since)) {
    next = fallOnUnitsIn(next, collapse, { d6Roller, grid });
  }
  return next;
}
