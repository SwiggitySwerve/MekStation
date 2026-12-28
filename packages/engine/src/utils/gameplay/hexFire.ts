/**
 * Fire and smoke on the board, what burns and what lights it, with the
 * optional rule Starting Fires, the smoke of a shell, and what the end of a
 * turn does with fires and smoke.
 * The one owner for a player's battle and the simulator. Without the rule only
 * the smoke of shells rolls dice. Rules and limits: hexFire.RULES.md. MegaMek
 * 48fcb2f64a1b.
 */
import type {
  IAttackDeclaredPayload,
  IAttackResolvedPayload,
  IEnvironmentalConditions,
  IGameEvent,
  IHex,
  IHexCoordinate,
  IHexGrid,
  ITerrainChangedPayload,
  ITerrainFeature,
} from '@/types/gameplay';
import type { ICombatLog } from '@/types/gameplay/GameSessionStateTypes';
import type { ISmallUnitWeaponFacts } from '@/types/gameplay/SmallUnitWeaponTypes';

import {
  Facing,
  GameEventType,
  TERRAIN_PROPERTIES,
  TerrainType,
} from '@/types/gameplay';

import type { D6Roller } from './diceTypes';

import { isInfernoBin } from './ammoTracking/state';
import { builtClass } from './buildingShelter';
import { missSpendsAmmoAndHeat } from './clusterWeapons';
import { isPlasmaCannon, isPlasmaRifle } from './damage/plasmaCannon';
import { isFlamer } from './damage/targetHeat';
import { BUILDING_RUBBLE } from './damageableCover';
import { isFoliage } from './foliage';
import { createTerrainChangedEvent } from './gameEvents';
import { appendEvent } from './gameSessionEvents';
import { START_FIRES } from './hexFireId';
import { coordToKey, hexNeighbor, hexNeighbors } from './hexMath';
import { smallArmIgnition } from './infantry/ignition';
import { getTerrainHeight, isFuelTankFeature } from './lineOfSight.terrain';
import { effectiveSessionGrid } from './sessionTerrain';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from './terrainEncoding';
import { weaponTypeText } from './weaponTypeText';

type Features = readonly ITerrainFeature[];

/** The 2d6 number that always lights: infernos and plasma. */
export const ALWAYS_LIGHTS = 0;

export function firesCanStart(
  optionalRules: readonly string[] | undefined,
): boolean {
  return optionalRules?.includes(START_FIRES) ?? false;
}

const isBuilding = (feature: ITerrainFeature) =>
  feature.type === TerrainType.Building && !isFuelTankFeature(feature);

const standingBuilding = (features: Features) =>
  features.find(
    (feature) => isBuilding(feature) && (feature.constructionFactor ?? 0) > 0,
  );

export const isBurning = (features: Features): boolean =>
  features.some((feature) => feature.type === TerrainType.Fire);

/** A fire lit on an earlier turn; one lit this turn neither heats nor spreads. */
export const burnsSinceEarlier = (features: Features): boolean =>
  features.some(
    (feature) => feature.type === TerrainType.Fire && !feature.justLit,
  );

/** What burns (Hex.java:706-710). Fuel tanks are left out: they explode. */
export function isIgnitable(features: Features): boolean {
  return (
    standingBuilding(features) !== undefined ||
    features.some(
      (feature) =>
        isFoliage(feature) ||
        feature.type === TerrainType.PlantedField ||
        feature.type === TerrainType.HeavyIndustrial,
    )
  );
}

/** Terrain, building and weather on the ignition roll, or undefined when no
 * fire can burn there. A building counts as the class it was built as, which
 * `place` tells of a damaged one (TWGameManager.java:11980-11998, PlanetaryConditions.java:457-490, :540). */
export function ignitionModifier(
  features: Features,
  weather: IEnvironmentalConditions | undefined,
  place?: {
    readonly events: readonly IGameEvent[];
    readonly hex: IHexCoordinate;
  },
): number | undefined {
  if (!isIgnitable(features)) return undefined;
  if (weather?.atmosphere === 'vacuum' || weather?.atmosphere === 'trace')
    return undefined;
  const building = standingBuilding(features);
  const has = (type: TerrainType, level = 1) =>
    features.some((each) => each.type === type && each.level >= level);
  return (
    (building
      ? builtClass(
          place?.events ?? [],
          place?.hex ?? { q: 0, r: 0 },
          building.constructionFactor ?? 0,
        ) - 3
      : 0) +
    (has(TerrainType.Jungle) ? 1 : 0) +
    (has(TerrainType.PlantedField) ? -1 : 0) +
    (has(TerrainType.Snow, 2) ? 2 : 0) +
    { none: 0, light_rain: 1, heavy_rain: 2, snow: 2 }[
      weather?.precipitation ?? 'none'
    ] +
    { none: 0, moderate: 2, strong: 4 }[weather?.wind ?? 'none']
  );
}

/**
 * Weapons MegaMek flags F_NO_FIRES: Gauss weapons, designators, the small and
 * micro lasers that are not pulse or heavy, Clan and one-shot SRMs and the SRM 2.
 */
function startsNoFires(weaponId: string, weaponName: string): boolean {
  const name = weaponTypeText(weaponId, weaponName);
  return (
    /gauss|rail gun|\btag\b|narc|c3 remote|extinguisher|micro/i.test(name) ||
    (/small/i.test(name) &&
      /laser/i.test(name) &&
      !/pulse|heavy|chemical|improved/i.test(name)) ||
    (/\bsrm\b/i.test(name) && /\bsrm[\s-]?2\b|clan|\b(i-)?os\b/i.test(name))
  );
}

/**
 * The 2d6 number a weapon needs to light a hex before modifiers, or undefined
 * when it starts no fires (WeaponType.java:898-917). Inferno rounds always do.
 */
export function ignitionNumber(
  weaponId: string,
  weaponName: string,
  inferno = false,
  facts?: ISmallUnitWeaponFacts,
): number | undefined {
  if (inferno) return ALWAYS_LIGHTS;
  if (facts && facts.carriedBy !== 'fieldGun')
    return smallArmIgnition(facts, weaponName);
  if (startsNoFires(weaponId, weaponName)) return undefined;
  if (isFlamer(weaponId, weaponName)) return 4;
  if (
    isPlasmaRifle(weaponId, weaponName) ||
    isPlasmaCannon(weaponId, weaponName)
  )
    return ALWAYS_LIGHTS;
  return /ppc|laser/i.test(weaponTypeText(weaponId, weaponName)) ? 7 : 9;
}

/** The hex with a fire lit this turn. */
function withFire(features: Features): Features {
  return [...features, { type: TerrainType.Fire, level: 1, justLit: true }];
}

/** An inferno bomb's fire (Terrains.java:104); an ordinary one is 1. */
const INFERNO_BOMB_FIRE = 3;

/** An inferno fire needs nothing to burn (FireProcessor.java:165-169). */
const burnsWithoutFuel = (features: Features): boolean =>
  features.some(({ type, level }) => type === TerrainType.Fire && level > 1);

/** One hex rewritten from `features`, as the event that records it. */
export function change(
  hex: IHex,
  features: Features,
  reason: ITerrainChangedPayload['reason'],
  sourceUnitId?: string,
): ITerrainChangedPayload {
  return {
    hex: hex.coord,
    terrain: terrainStringFromFeatures(features),
    elevation: hex.elevation,
    previousTerrain: hex.terrain,
    previousElevation: hex.elevation,
    reason,
    ...(sourceUnitId ? { sourceUnitId } : {}),
  };
}

export function record<Log extends ICombatLog>(
  log: Log,
  payload: ITerrainChangedPayload,
): Log {
  const { turn, phase } = log.currentState;
  return appendEvent(
    log,
    createTerrainChangedEvent(log.id, log.events.length, turn, phase, payload),
  );
}

export interface IIgnition {
  readonly lit: boolean;
  /** Absent for a shot that always lights. */
  readonly roll?: number;
  readonly needed: number;
}

/**
 * The 2d6 to light a hex with a weapon's `number`. Undefined, with no die
 * rolled, where it already burns, nothing burns, or the rule is off.
 */
export function rollIgnition(
  log: ICombatLog,
  hex: IHexCoordinate,
  number: number,
  d6: D6Roller,
  grid: IHexGrid | undefined,
): IIgnition | undefined {
  const tile = effectiveSessionGrid(log, grid)?.hexes.get(coordToKey(hex));
  const { optionalRules, environmentalConditions } = log.config;
  if (!tile || !firesCanStart(optionalRules)) return undefined;
  const features = terrainFeaturesFromString(tile.terrain);
  const modifier = ignitionModifier(features, environmentalConditions, {
    events: log.events,
    hex,
  });
  if (modifier === undefined || isBurning(features)) return undefined;
  if (number === ALWAYS_LIGHTS) return { lit: true, needed: ALWAYS_LIGHTS };
  const needed = number + modifier;
  const roll = d6() + d6();
  return { lit: roll >= needed, roll, needed };
}

/**
 * The roll of a shot that may light a hex by accident: `atMost` or less on
 * 2d6, then its number +2. Undefined where snow lies, where `rollIgnition`
 * rolls nothing, and when the first roll is higher
 * (TWGameManager.java:11955-11978).
 */
export function rollAccidentalIgnition(
  log: ICombatLog,
  hex: IHexCoordinate,
  number: number,
  atMost: number,
  d6: D6Roller,
  grid: IHexGrid | undefined,
): IIgnition | undefined {
  if (!firesCanStart(log.config.optionalRules)) return undefined;
  const tile = effectiveSessionGrid(log, grid)?.hexes.get(coordToKey(hex));
  const features = terrainFeaturesFromString(tile?.terrain ?? '');
  if (
    ignitionModifier(features, log.config.environmentalConditions) ===
      undefined ||
    isBurning(features) ||
    features.some(({ type }) => type === TerrainType.Snow) ||
    d6() + d6() > atMost
  )
    return undefined;
  return rollIgnition(
    log,
    hex,
    number === ALWAYS_LIGHTS ? ALWAYS_LIGHTS : number + 2,
    d6,
    grid,
  );
}

/** Record the fire of a hex that was lit, unless the shot left nothing to burn. */
export function lightHex<Log extends ICombatLog>(
  log: Log,
  hex: IHexCoordinate,
  attackerId: string,
  grid: IHexGrid | undefined,
): Log {
  const tile = effectiveSessionGrid(log, grid)?.hexes.get(coordToKey(hex));
  const features = terrainFeaturesFromString(tile?.terrain ?? '');
  return tile && isIgnitable(features) && !isBurning(features)
    ? record(log, change(tile, withFire(features), 'fire', attackerId))
    : log;
}

/**
 * The fire of an inferno bomb, on any ground and over a lesser fire
 * (TWGameManager.java:25474-25500, :32434-32438).
 */
export function lightInfernoBomb<Log extends ICombatLog>(
  log: Log,
  hex: IHexCoordinate,
  attackerId: string,
  grid: IHexGrid | undefined,
): Log {
  const { optionalRules, environmentalConditions } = log.config;
  const atmosphere = environmentalConditions?.atmosphere;
  const tile = effectiveSessionGrid(log, grid)?.hexes.get(coordToKey(hex));
  if (
    !tile ||
    !firesCanStart(optionalRules) ||
    atmosphere === 'vacuum' ||
    atmosphere === 'trace'
  )
    return log;
  const features = terrainFeaturesFromString(tile.terrain);
  if (burnsWithoutFuel(features)) return log;
  const lit: Features = [
    ...features.filter(({ type }) => type !== TerrainType.Fire),
    { type: TerrainType.Fire, level: INFERNO_BOMB_FIRE, justLit: true },
  ];
  return record(log, change(tile, lit, 'fire', attackerId));
}

/**
 * Shots of this phase that missed a unit on the ground and may have lit its
 * hex: 3 or less on 2d6, then the weapon's number +2. Not with a building or
 * snow there (WeaponHandler.java:538-551).
 */
export function lightStrayFires<Log extends ICombatLog>(
  log: Log,
  d6: D6Roller,
  grid: IHexGrid | undefined,
): Log {
  if (!firesCanStart(log.config.optionalRules)) return log;
  const { turn, phase } = log.currentState;
  const events = log.events.filter(
    (event) => event.turn === turn && event.phase === phase,
  );
  const names = new Map(
    events
      .filter((event) => event.type === GameEventType.AttackDeclared)
      .flatMap((event) => {
        const { attackerId, weaponAttacks } =
          event.payload as IAttackDeclaredPayload;
        return (weaponAttacks ?? []).map(
          ({ weaponId, weaponName }) =>
            [`${attackerId}:${weaponId}`, weaponName] as const,
        );
      }),
  );
  let next = log;
  for (const event of events) {
    if (event.type !== GameEventType.AttackResolved) continue;
    const shot = event.payload as IAttackResolvedPayload;
    const target = next.currentState.units[shot.targetId];
    const attacker = next.currentState.units[shot.attackerId];
    const name = names.get(`${shot.attackerId}:${shot.weaponId}`) ?? '';
    if (
      shot.hit ||
      !target ||
      target.isAirborne ||
      !missSpendsAmmoAndHeat(shot.weaponId, name)
    )
      continue;
    const tile = effectiveSessionGrid(next, grid)?.hexes.get(
      coordToKey(target.position),
    );
    const features = terrainFeaturesFromString(tile?.terrain ?? '');
    const number = ignitionNumber(
      shot.weaponId,
      name,
      false,
      attacker?.smallUnitWeaponsById?.[shot.weaponId],
    );
    if (
      number === undefined ||
      features.some(({ type }) => type === TerrainType.Building)
    )
      continue;
    const bin = attacker?.ammoState?.[shot.ammoBinId ?? ''];
    const ignition = rollAccidentalIgnition(
      next,
      target.position,
      bin !== undefined && isInfernoBin(bin) ? ALWAYS_LIGHTS : number,
      3,
      d6,
      grid,
    );
    if (ignition?.lit)
      next = lightHex(next, target.position, shot.attackerId, grid);
  }
  return next;
}

type HexCloud = NonNullable<ITerrainFeature['smokeClouds']>[number];
interface ISmokeCloud extends HexCloud {
  readonly hexes: readonly IHexCoordinate[];
}

const HEAVY_SMOKE = 2;
/** Smoke of a shell is gone at the end of the third turn after it landed. */
const SHELL_SMOKE_TURNS = 3;

/**
 * Heavy smoke of a shell over the hex it hits and the six around it, a cloud
 * for each (TWGameManager.java:7164-7195). It needs no Starting Fires.
 */
export function laySmoke<Log extends ICombatLog>(
  log: Log,
  center: IHexCoordinate,
  attackerId: string,
  grid: IHexGrid | undefined,
): Log {
  const { turn } = log.currentState;
  const board = effectiveSessionGrid(log, grid);
  return [center, ...hexNeighbors(center)].reduce((next, hex) => {
    const key = coordToKey(hex);
    const tile = board?.hexes.get(key);
    if (!tile) return next;
    const features = terrainFeaturesFromString(tile.terrain);
    const smoke: ITerrainFeature = {
      type: TerrainType.Smoke,
      level: HEAVY_SMOKE,
      smokeClouds: [
        ...features.flatMap(({ smokeClouds }) => smokeClouds ?? []),
        {
          id: `${turn}:${next.events.length}:${key}`,
          level: HEAVY_SMOKE,
          untilTurn: turn + SHELL_SMOKE_TURNS,
        },
      ],
    };
    const others = features.filter(({ smokeClouds }) => !smokeClouds);
    return record(next, change(tile, [...others, smoke], 'smoke', attackerId));
  }, log);
}

const turned = (direction: Facing, by: number): Facing =>
  ((direction + by + 6) % 6) as Facing;

/** The board while a turn ends: hexes are rewritten here, then recorded once. */
class BurningBoard {
  private readonly tiles = new Map<string, Features>();

  constructor(readonly grid: IHexGrid) {
    for (const [key, hex] of Array.from(grid.hexes))
      this.tiles.set(key, terrainFeaturesFromString(hex.terrain));
  }

  has(hex: IHexCoordinate): boolean {
    return this.tiles.has(coordToKey(hex));
  }

  at(hex: IHexCoordinate): Features {
    return this.tiles.get(coordToKey(hex)) ?? [];
  }

  set(hex: IHexCoordinate, features: Features): void {
    this.tiles.set(coordToKey(hex), features);
  }

  /** Ground level plus the building on it, which smoke must climb over. */
  roof(hex: IHexCoordinate): number {
    return this.ground(hex) + this.tallest(hex, isBuilding);
  }

  /** Ground level plus the tallest thing on it (Hex.java ceiling). */
  ceiling(hex: IHexCoordinate): number {
    return (
      this.ground(hex) +
      this.tallest(
        hex,
        ({ type }) => type !== TerrainType.Smoke && type !== TerrainType.Fire,
      )
    );
  }

  private ground(hex: IHexCoordinate): number {
    return this.grid.hexes.get(coordToKey(hex))?.elevation ?? 0;
  }

  private tallest(
    hex: IHexCoordinate,
    counts: (feature: ITerrainFeature) => boolean,
  ): number {
    return Math.max(
      0,
      ...this.at(hex)
        .filter(counts)
        .map((feature) =>
          getTerrainHeight(feature, TERRAIN_PROPERTIES[feature.type]),
        ),
    );
  }

  /** Take every cloud off the board and return them, oldest hexes first. */
  liftClouds(): readonly ISmokeCloud[] {
    const clouds = new Map<string, ISmokeCloud>();
    for (const [key, { coord }] of Array.from(this.grid.hexes)) {
      const features = this.tiles.get(key) ?? [];
      const smoke = features.filter((feature) => feature.smokeClouds);
      if (!smoke.length) continue;
      for (const cloud of smoke.flatMap((s) => s.smokeClouds ?? []))
        clouds.set(cloud.id, {
          ...cloud,
          hexes: [...(clouds.get(cloud.id)?.hexes ?? []), coord],
        });
      this.set(
        coord,
        features.filter((feature) => !feature.smokeClouds),
      );
    }
    return Array.from(clouds.values());
  }

  /** Two clouds over one hex are heavy smoke (FireProcessor.java:398-416). */
  layClouds(clouds: readonly ISmokeCloud[]): void {
    const over = new Map<string, HexCloud[]>();
    for (const { hexes, ...cloud } of clouds)
      for (const hex of hexes) {
        const key = coordToKey(hex);
        const here = over.get(key) ?? [];
        if (!here.some(({ id }) => id === cloud.id)) here.push(cloud);
        over.set(key, here);
      }
    for (const [key, { coord }] of Array.from(this.grid.hexes)) {
      const here = over.get(key);
      if (!here) continue;
      this.set(coord, [
        ...this.at(coord),
        {
          type: TerrainType.Smoke,
          level: here.length > 1 ? 2 : Math.max(...here.map((c) => c.level)),
          smokeClouds: here,
        },
      ]);
    }
  }
}

/**
 * Where the wind takes the smoke of one hex: undefined when it falls apart over
 * a drop of more than 4 levels, a hex off the board when it blows away. A climb
 * of more than 4 turns it right, then left, else it stays
 * (FireProcessor.java:462-528).
 */
function driftedTo(
  board: BurningBoard,
  from: IHexCoordinate,
  direction: Facing,
  steps: number,
): IHexCoordinate | undefined {
  let at = from;
  for (let step = 0; step < steps; step += 1) {
    // Right of the wind is one turn; left of that turn is the wind again.
    const next = [0, 1, 0]
      .map((turn) => hexNeighbor(at, turned(direction, turn)))
      .find((hex) => !board.has(hex) || board.roof(hex) - board.roof(at) <= 4);
    if (!next) return at;
    if (!board.has(next)) return next;
    if (board.roof(at) - board.roof(next) > 4) return undefined;
    at = next;
  }
  return at;
}

/**
 * Drift, then one 2d6 for each cloud to thin out; a shell's cloud ends with its
 * last turn (FireProcessor.java:315-385, :540-565).
 */
function driftSmoke(
  board: BurningBoard,
  clouds: readonly ISmokeCloud[],
  direction: Facing,
  wind: IEnvironmentalConditions['wind'],
  turn: number,
  d6: D6Roller,
): readonly ISmokeCloud[] {
  const steps = { none: 0, moderate: 1, strong: 2 }[wind];
  const thinsAbove = { none: 10, moderate: 9, strong: 7 }[wind];
  return clouds.flatMap((cloud) => {
    const hexes = cloud.hexes.flatMap((hex) => {
      const to = driftedTo(board, hex, direction, steps);
      return to && board.has(to) ? [to] : [];
    });
    if (!hexes.length || turn >= (cloud.untilTurn ?? Infinity)) return [];
    const level = d6() + d6() > thinsAbove ? cloud.level - 1 : cloud.level;
    return level > 0 ? [{ ...cloud, hexes, level }] : [];
  });
}

/**
 * Spread from one fire: downwind on 9, 60 degrees to either side on 11, and two
 * hexes downwind at +3 over a hex that does not burn
 * (FireProcessor.java:268-340).
 */
function spreadFire(
  board: BurningBoard,
  from: IHexCoordinate,
  direction: Facing,
  wind: IEnvironmentalConditions['wind'],
  burns: (hex: IHexCoordinate) => boolean,
  d6: D6Roller,
): void {
  const direct = 9 - { none: 0, moderate: 2, strong: 5 }[wind];
  const aside = 11 - (wind === 'moderate' ? 1 : 0);
  const height = board.ceiling(from);
  const reach = (hex: IHexCoordinate, needed: number) => {
    if (
      board.has(hex) &&
      Math.abs(board.ceiling(hex) - height) <= 4 &&
      !isBurning(board.at(hex)) &&
      burns(hex) &&
      d6() + d6() >= needed
    )
      board.set(hex, withFire(board.at(hex)));
  };
  const next = hexNeighbor(from, direction);
  const beyond = hexNeighbor(next, direction);
  reach(next, direct);
  if (
    board.has(next) &&
    board.has(beyond) &&
    !isBurning(board.at(next)) &&
    (height >= board.ceiling(next) ||
      board.ceiling(beyond) >= board.ceiling(next))
  )
    reach(beyond, direct + 3);
  reach(hexNeighbor(from, turned(direction, 1)), aside);
  reach(hexNeighbor(from, turned(direction, -1)), aside);
}

/** The light or heavy smoke one fire makes: the three hexes downwind of it
 * (FireProcessor.java:222-246, TWGameManager.java:25578-25628). */
function smokeOf(
  board: BurningBoard,
  fire: IHexCoordinate,
  direction: Facing,
  id: string,
  events: readonly IGameEvent[],
): ISmokeCloud {
  const hexes = [0, 1, -1]
    .map((turn) => hexNeighbor(fire, turned(direction, turn)))
    .filter((hex) => board.has(hex));
  const heavy = hexes.some((hex) => {
    const building = standingBuilding(board.at(hex));
    return (
      building !== undefined &&
      builtClass(events, hex, building.constructionFactor ?? 0) > 2
    );
  });
  return { id, hexes, level: heavy ? 2 : 1 };
}

/** A fire two points deeper into its building, which is rubble at 0. */
function burnedDown(features: Features): Features {
  const building = standingBuilding(features);
  if (!building) return features;
  const constructionFactor = (building.constructionFactor ?? 0) - 2;
  const left =
    constructionFactor > 0
      ? { ...building, constructionFactor }
      : BUILDING_RUBBLE;
  return features.map((feature) => (feature === building ? left : feature));
}

const fireOf = (features: Features) =>
  JSON.stringify(
    features.filter((feature) => feature.type !== TerrainType.Smoke),
  );

/**
 * The end of a turn (FireProcessor.java:103-262): smoke drifts and thins out,
 * buildings burn down, fires with nothing left to burn go out, those lit on an
 * earlier turn spread, and every fire makes smoke. The wind's direction is one
 * die, rolled for the battle's first fire or the first smoke that may drift.
 * Without Starting Fires only the smoke of shells changes, and in the turn it
 * was laid not even that.
 */
export function endTurnFires<Log extends ICombatLog>(
  log: Log,
  d6: D6Roller,
  grid: IHexGrid | undefined,
): Log {
  const { turn } = log.currentState;
  const fires = firesCanStart(log.config.optionalRules);
  const current = effectiveSessionGrid(log, grid);
  if (!current) return log;
  const board = new BurningBoard(current);
  const hexes = Array.from(current.hexes.values());
  const lifted = board.liftClouds();
  const isNew = ({ id }: ISmokeCloud) => id.startsWith(`${turn}:`);
  const older = lifted.filter((cloud) => !isNew(cloud));
  const burning = () =>
    fires
      ? hexes.map((hex) => hex.coord).filter((hex) => isBurning(board.at(hex)))
      : [];
  if (!older.length && !burning().length) return log;

  const weather = log.config.environmentalConditions;
  const wind = weather?.wind ?? 'none';
  const direction =
    log.currentState.windDirection ?? turned(Facing.North, d6() - 1);
  const clouds = [
    ...lifted.filter(isNew),
    ...driftSmoke(board, older, direction, wind, turn, d6),
  ];

  for (const hex of burning()) {
    const features = board.at(hex);
    const left = burnsSinceEarlier(features) ? burnedDown(features) : features;
    board.set(
      hex,
      isIgnitable(left) || burnsWithoutFuel(left)
        ? left
        : left.filter(({ type }) => type !== TerrainType.Fire),
    );
  }
  const burns = (hex: IHexCoordinate) =>
    ignitionModifier(board.at(hex), weather) !== undefined;
  for (const hex of burning())
    if (burnsSinceEarlier(board.at(hex)))
      spreadFire(board, hex, direction, wind, burns, d6);

  const smoke = burning().map((hex) =>
    smokeOf(board, hex, direction, `${turn}:${coordToKey(hex)}`, log.events),
  );
  for (const hex of burning())
    board.set(
      hex,
      board.at(hex).map((feature) => {
        const { justLit: _lit, ...fire } = feature;
        return feature.justLit ? fire : feature;
      }),
    );
  board.layClouds([...clouds, ...smoke]);

  let next = log;
  for (const hex of hexes) {
    const features = board.at(hex.coord);
    if (terrainStringFromFeatures(features) === hex.terrain) continue;
    const onlySmoke =
      fireOf(features) === fireOf(terrainFeaturesFromString(hex.terrain));
    next = record(next, {
      ...change(hex, features, onlySmoke ? 'smoke' : 'fire'),
      ...(next.currentState.windDirection === undefined
        ? { windDirection: direction }
        : {}),
    });
  }
  return next;
}
