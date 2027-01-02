/**
 * What a building does for the units inside it when they are hit: it takes
 * part of each blow itself. The one owner for a player's battle and the
 * simulator. Rules and limits: buildingOccupants.RULES.md. MegaMek
 * 48fcb2f64a1b.
 */
import type {
  IGameEvent,
  IHexCoordinate,
  IHexGrid,
  ITerrainChangedPayload,
  ITerrainFeature,
  IUnitGameState,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';

import { GameEventType, GamePhase, TerrainType } from '@/types/gameplay';

import type { ILOSResult } from './lineOfSight.types';

import { computeBuildingDamageTerrainChange } from './damageableCover';
import { createTerrainChangedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { coordToKey, hexLine } from './hexMath';
import { infantryKind } from './infantry/identity';
import {
  dividedInterveningHexes,
  isDividedLosBearing,
} from './lineOfSight.geometry';
import { isFuelTankFeature } from './lineOfSight.terrain';
import { SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES } from './physicalAttacks/types';
import { effectiveSessionGrid } from './sessionTerrain';
import { terrainFeaturesFromString } from './terrainEncoding';

/**
 * Light, medium, heavy or hardened as 1 to 4, by the construction factor each
 * class starts with (BuildingType.java: 15, 40, 90, 120).
 */
export function buildingClass(constructionFactor: number): number {
  if (constructionFactor <= 15) return 1;
  if (constructionFactor <= 40) return 2;
  return constructionFactor <= 90 ? 3 : 4;
}

/**
 * The building of a hex that has a recorded construction factor. A building the
 * board gives no factor, and a fuel tank, are none of this file's business.
 */
export function standingBuildingOf(
  terrain: string | undefined,
): (ITerrainFeature & { readonly constructionFactor: number }) | undefined {
  return terrainFeaturesFromString(terrain ?? '').find(
    (
      feature,
    ): feature is ITerrainFeature & { readonly constructionFactor: number } =>
      feature.type === TerrainType.Building &&
      feature.level > 0 &&
      !isFuelTankFeature(feature) &&
      (feature.constructionFactor ?? 0) > 0,
  );
}

/** The terrain changes of one hex, oldest first. */
function changesOf(
  events: readonly IGameEvent[],
  hex: IHexCoordinate,
): readonly (IGameEvent & { readonly payload: ITerrainChangedPayload })[] {
  const key = coordToKey(hex);
  return events.filter(
    (event): event is IGameEvent & { payload: ITerrainChangedPayload } =>
      event.type === GameEventType.TerrainChanged &&
      coordToKey((event.payload as ITerrainChangedPayload).hex) === key,
  );
}

/** When a blow lands, and the log and board it lands on. */
export interface IShelterScene {
  readonly events: readonly IGameEvent[];
  readonly turn: number;
  readonly phase: GamePhase;
  readonly units: Readonly<Record<string, IUnitGameState>>;
  readonly board: IHexGrid | undefined;
}

/**
 * The hex as the phase began. A building shields by the construction factor it
 * had then (IBuilding.java:325, TWGameManager.java:28934), so it still shields
 * after a shot of this phase brought it down.
 */
export function phaseStartTerrain(
  scene: Omit<IShelterScene, 'units'>,
  hex: IHexCoordinate,
): string | undefined {
  const first = changesOf(scene.events, hex).find(
    (event) => event.turn === scene.turn && event.phase === scene.phase,
  );
  return (
    first?.payload.previousTerrain ??
    scene.board?.hexes.get(coordToKey(hex))?.terrain
  );
}

/** The class a building was built as: by its factor before any damage. */
export function builtClass(
  events: readonly IGameEvent[],
  hex: IHexCoordinate,
  now: number,
): number {
  const [first] = changesOf(events, hex);
  return buildingClass(
    standingBuildingOf(first?.payload.previousTerrain)?.constructionFactor ??
      now,
  );
}

/**
 * The share of an attack on a building that reaches the infantry inside: light,
 * medium, heavy, hardened (IBuilding.java:349-371).
 */
const SHARE_REACHING_INSIDE = [0.75, 0.5, 0.25, 0];

/** That share for the building in `hex`, which has the factor `now`. */
export function shareReachingInside(
  events: readonly IGameEvent[],
  hex: IHexCoordinate,
  now: number,
): number {
  return SHARE_REACHING_INSIDE[builtClass(events, hex, now) - 1] ?? 0;
}

/**
 * Levels a unit is above the floor of its hex: only a flying vehicle or a
 * hovering AirMek leaves the ground floor, as battles record no other floors.
 */
export function floorOf(unit: IUnitGameState): number {
  const combat = unit.combatState;
  return combat?.kind === 'vehicle'
    ? (combat.state.altitude ?? 0)
    : (unit.lamAirMekAltitude ?? 0);
}

/**
 * Whether the unit is wholly inside a building of `level` floors. One on the
 * roof or above is not (Compute.java:6489), and one whose head stands out of it
 * is shielded only by cover (WeaponHandler.java:1798-1807).
 */
export function isInside(unit: IUnitGameState, level: number): boolean {
  // A standing 'Mech fills a level more than a prone one or any other unit.
  const height = unit.combatState || unit.prone ? 0 : (unit.unitHeight ?? 1);
  return standsInside(unit, level - height);
}

/** Whether the unit's feet are below the roof of a building of `level` floors. */
function standsInside(unit: IUnitGameState, level: number): boolean {
  if (unit.isAirborne || unit.combatState?.kind === 'aero') return false;
  return floorOf(unit) < level;
}

/** Two hexes of one building; those without a building id count as one. */
export function isSameBuilding(
  one: ITerrainFeature | undefined,
  other: ITerrainFeature | undefined,
): boolean {
  if (!one || !other) return false;
  return (
    one.buildingId === undefined ||
    other.buildingId === undefined ||
    one.buildingId === other.buildingId
  );
}

/**
 * Whether a building keeps melee from `target`: 'closed' to an attacker that
 * does not stand in it, 'shared' with one that does. Melee asks where the feet
 * are, not the head (PhysicalAttackAction.java:147-158, Compute.java:6450-6490).
 */
export function shelterFromMelee(
  board: IHexGrid,
  attacker: IUnitGameState,
  target: IUnitGameState,
): 'closed' | 'shared' | undefined {
  const [from, to] = [attacker, target].map((unit) => {
    const building = standingBuildingOf(
      board.hexes.get(coordToKey(unit.position))?.terrain,
    );
    return building && standsInside(unit, building.level)
      ? building
      : undefined;
  });
  if (!to) return undefined;
  return isSameBuilding(from, to) ? 'shared' : 'closed';
}

/** Whether every hex of `line`, from the attacker's on, is in one building. */
function staysInOneBuilding(
  scene: Omit<IShelterScene, 'units'>,
  attacker: IUnitGameState,
  line: readonly IHexCoordinate[],
): boolean {
  let id: string | undefined;
  return line.every((hex, index) => {
    const building = standingBuildingOf(phaseStartTerrain(scene, hex));
    if (!building) return false;
    if (index === 0 && !isInside(attacker, building.level)) return false;
    if (id !== undefined && building.buildingId !== undefined)
      return building.buildingId === id;
    id ??= building.buildingId;
    return true;
  });
}

/**
 * Whether a shot stays inside one building from muzzle to target
 * (ComputeToHit.java:638, WeaponHandler.java:1164-1168). Hexes without a
 * building id count as one building.
 */
export function firedThroughOneBuilding(
  scene: Omit<IShelterScene, 'units'>,
  attacker: IUnitGameState,
  to: IHexCoordinate,
): boolean {
  return staysInOneBuilding(scene, attacker, hexLine(attacker.position, to));
}

/**
 * Whether `target` is infantry inside a building that `from`, a shooter or a
 * spotter, is not in. A line between two hexes must stay inside on both sides
 * (LosEffects.java:1200-1204, :1296-1304).
 */
export function isProtectedInfantry(
  scene: Omit<IShelterScene, 'units'>,
  from: IUnitGameState,
  target: IUnitGameState,
): boolean {
  const { combatState, position, unitType } = target;
  if (!infantryKind({ combatStateKind: combatState?.kind, unitType }))
    return false;
  const building = standingBuildingOf(phaseStartTerrain(scene, position));
  if (!building || !isInside(target, building.level)) return false;
  const start = from.position;
  const lines = isDividedLosBearing(start, position)
    ? dividedInterveningHexes(start, position).map((side) => [
        start,
        ...side,
        position,
      ])
    : [hexLine(start, position)];
  return !lines.every((line) => staysInOneBuilding(scene, from, line));
}

/**
 * The line of sight as a direct shot may use it: blocked at infantry that a
 * building protects, though the shooter sees it (LosEffects.java:933-939,
 * :1047-1049). The one check for every order, forecast and computer player.
 */
export function sightOfShot(
  sight: ILOSResult,
  scene: Omit<IShelterScene, 'units'>,
  from: IUnitGameState | undefined,
  target: IUnitGameState | undefined,
): ILOSResult {
  return sight.hasLOS &&
    from &&
    target &&
    isProtectedInfantry(scene, from, target)
    ? {
        ...sight,
        hasLOS: false,
        blockedBy: target.position,
        infantryProtected: true,
      }
    : sight;
}

/**
 * Physical attacks a building takes part of: punch, kick, charge, jump jets,
 * hand weapons (TWGameManager.java:12514, :12807, :13060, :14547, :16116) and
 * the frenzy of a ProtoMech (:13259).
 * Death from above, thrashing and brushing off are not shielded.
 */
const SHIELDED_PHYSICAL_ATTACKS: ReadonlySet<string> = new Set([
  'punch',
  'kick',
  'charge',
  'jump-jet-attack',
  'frenzy',
  ...SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
]);

/**
 * What the building around `target` takes of each blow: a tenth of the factor it
 * began the phase with, rounded up (IBuilding.java:325). 0 when none shields it.
 * A shooter in the same building gets past it (WeaponHandler.java:1164-1192).
 */
export function shelterAbsorption(
  scene: Omit<IShelterScene, 'units'>,
  target: IUnitGameState,
  attacker?: IUnitGameState,
): number {
  if (!scene.board) return 0;
  const building = standingBuildingOf(
    phaseStartTerrain(scene, target.position),
  );
  if (
    !building ||
    !isInside(target, building.level) ||
    (attacker && firedThroughOneBuilding(scene, attacker, target.position))
  )
    return 0;
  return Math.ceil(building.constructionFactor / 10);
}

export interface IShelteredBlows {
  /** What reaches the unit of each blow. */
  readonly damages: readonly number[];
  /** The damage the building took for it, when it has any left to lose. */
  readonly change?: ITerrainChangedPayload;
}

/**
 * Each blow on a unit inside a building is lowered by `shelterAbsorption`, which
 * the building takes instead (WeaponHandler.java:1812-1827). Leave `attackerId`
 * out for a physical attack, which is lowered from inside the building too
 * (TWGameManager.java:12514-12526), and name its kind.
 */
export function shelterBlows(
  scene: IShelterScene,
  blows: {
    readonly targetId: string;
    readonly attackerId?: string;
    /** The kind of a physical attack; absent for a shot. */
    readonly physicalAttack?: string;
    readonly damages: readonly number[];
  },
): IShelteredBlows {
  const unchanged = { damages: blows.damages };
  if (
    blows.physicalAttack !== undefined &&
    !SHIELDED_PHYSICAL_ATTACKS.has(blows.physicalAttack)
  )
    return unchanged;
  const target = scene.units[blows.targetId];
  if (!target || !scene.board) return unchanged;
  const absorption = shelterAbsorption(
    scene,
    target,
    blows.attackerId === undefined ? undefined : scene.units[blows.attackerId],
  );
  if (absorption === 0) return unchanged;
  const damages = blows.damages.map((damage) =>
    Math.max(0, damage - absorption),
  );
  const taken = blows.damages.reduce(
    (sum, damage) => sum + Math.max(0, Math.min(absorption, damage)),
    0,
  );
  const change = computeBuildingDamageTerrainChange({
    grid: scene.board,
    coord: target.position,
    damage: taken,
    attackerId: blows.attackerId ?? blows.targetId,
  });
  return { damages, ...(change ? { change } : {}) };
}

/**
 * `shelterBlows` on a battle's log: what reaches the unit, on a session that has
 * recorded the building's loss.
 */
export function shelterSessionBlows<Log extends ICombatLog>(
  log: Log,
  grid: IHexGrid | undefined,
  phase: GamePhase,
  blows: Parameters<typeof shelterBlows>[1],
): { readonly session: Log; readonly damages: readonly number[] } {
  const { turn, units } = log.currentState;
  const board = effectiveSessionGrid(log, grid);
  const { damages, change } = shelterBlows(
    { events: log.events, turn, phase, units, board },
    blows,
  );
  return {
    damages,
    session: change
      ? appendEvent(
          log,
          createTerrainChangedEvent(
            log.id,
            log.events.length,
            turn,
            phase,
            change,
          ),
        )
      : log,
  };
}

/** Whether a building stops all of a physical attack that would do damage. */
export function absorbsWholeBlow(
  log: ICombatLog,
  grid: IHexGrid | undefined,
  blow: {
    readonly targetId: string;
    readonly physicalAttack: string;
    readonly damage: number;
  },
): boolean {
  const { targetId, physicalAttack, damage } = blow;
  if (damage <= 0) return false;
  const { damages } = shelterSessionBlows(log, grid, GamePhase.PhysicalAttack, {
    targetId,
    physicalAttack,
    damages: [damage],
  });
  return damages[0] === 0;
}
