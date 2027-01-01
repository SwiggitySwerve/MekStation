/** Battles between units read from the published catalog, set up as a player's
 * battle is: the unit file, the compendium adapter, then `InteractiveSession`. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IAdaptedUnit } from '@/engine/types';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type {
  IEnvironmentalConditions,
  IGameCreatedPayload,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHexCoordinate,
  IHexGrid,
  ITerrainFeature,
  IUnitGameState,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { SeededRandom } from '@/simulation/core';
import { Facing, GamePhase, GameSide, MovementType } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { isInFlight } from '@/utils/gameplay/aerospace/flightStatus';
import { scaleMovementPoints } from '@/utils/gameplay/environmentalModifiers';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { poorVisibilityMovementCost } from '@/utils/gameplay/movement/movementStepCost';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { adaptUnitFromData } from '../adapters/CompendiumAdapter';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';

const UNITS = join(process.cwd(), 'public/data/units');
const TARGET = 'battlemechs/2-star-league/standard/Atlas AS7-D';

export type CatalogUnitFile = IFullUnit & {
  readonly criticalSlots?: Readonly<Record<string, readonly (string | null)[]>>;
};

export function readCatalogUnit(file: string): CatalogUnitFile {
  return JSON.parse(
    readFileSync(join(UNITS, `${file}.json`), 'utf8'),
  ) as CatalogUnitFile;
}

/** The unit with every bin matching `slotName` refilled. */
export function reloaded(
  file: string,
  slotName: RegExp,
  rounds: string,
): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) => (slotName.test(slot ?? '') ? rounds : slot)),
      ]),
    ),
  };
}

/** The launcher's rounds are infernos. */
export const withInfernos = (file: string): CatalogUnitFile =>
  reloaded(file, /^IS Ammo SRM-6$/, 'SRM Inferno Ammo');

const unitFiles = new Map<string, readonly string[]>();

/** Every unit file of a family, without its index files; listed once. */
export function catalogUnitFiles(family: string): readonly string[] {
  const listed = unitFiles.get(family);
  if (listed) return listed;
  const files = readdirSync(join(UNITS, family), {
    recursive: true,
    encoding: 'utf8',
  })
    .filter((name) => name.endsWith('.json') && !/index|manifest/i.test(name))
    .map((name) => join(family, name.slice(0, -'.json'.length)))
    .sort();
  unitFiles.set(family, files);
  return files;
}

export function adapted(
  source: string | CatalogUnitFile,
  side: GameSide,
  id: string,
): IAdaptedUnit {
  const unit = adaptUnitFromData(
    typeof source === 'string' ? readCatalogUnit(source) : source,
    { side },
  );
  if (!unit) throw new Error(`Unit did not load: ${String(source)}`);
  return { ...unit, id };
}

export const pilot = (id: string, side: GameSide): IGameUnit => ({
  id,
  name: id,
  side,
  unitRef: id,
  pilotRef: id,
  gunnery: 4,
  piloting: 5,
});

export interface ICatalogBattle {
  readonly session: InteractiveSession;
  readonly attacker: IAdaptedUnit;
  readonly target: IAdaptedUnit;
  /** Fire every named weapon this turn. `dice` start with the attack roll. */
  readonly fire: (
    weaponIds: readonly string[],
    dice: readonly number[],
    modes?: Readonly<Record<string, WeaponFireMode>>,
  ) => { events: readonly IGameEvent[]; diceDrawn: number };
  /** The next dice the battle rolls; after them every die is a 3. */
  readonly load: (dice: readonly number[]) => void;
  /** Play on to the next weapon phase with both units standing still. */
  readonly nextWeaponPhase: () => void;
}

const waterTerrain = (level: number) =>
  terrainStringFromFeatures([{ type: TerrainType.Water, level }]);

export interface ICatalogBattleSetting {
  /** A second unit of the attacker's side, which stays where it deploys. */
  readonly friend?: string;
  /** More enemies, which stay where they deploy: `foe`, `foe-2` and so on. */
  readonly foe?: string | readonly string[];
  /** Hexes with heavy woods. */
  readonly woods?: readonly IHexCoordinate[];
  readonly lightWoods?: readonly IHexCoordinate[];
  /** Hexes raised one level, or by `level`. */
  readonly hills?: readonly (IHexCoordinate & { readonly level?: number })[];
  /** Hexes with water of depth 1, or of `depth`. */
  readonly water?: readonly (IHexCoordinate & { readonly depth?: number })[];
  /** Hexes with a one-story building of this construction factor. */
  readonly buildings?: readonly (IHexCoordinate & { readonly cf: number })[];
  /** Hexes with any other terrain. */
  readonly terrain?: readonly (IHexCoordinate & {
    readonly features: readonly ITerrainFeature[];
  })[];
  /** Pilot abilities by unit id. */
  readonly abilities?: Readonly<Record<string, readonly string[]>>;
  /** What the attacker's pilot brings, such as abilities. */
  readonly attackerPilot?: Partial<IGameUnit>;
  readonly targetPilot?: Partial<IGameUnit>;
  /** Weather, light and gravity; a clear day when left out. */
  readonly conditions?: IEnvironmentalConditions;
  /** The last turn of the battle; none when left out. */
  readonly turnLimit?: number;
  /** What decides the battle; elimination when left out. */
  readonly victoryConditions?: readonly string[];
  /** Each side sees only what its units see. */
  readonly fogOfWar?: boolean;
  /** Minefields on the map from the opening, by `q,r`. */
  readonly minefields?: IGameCreatedPayload['minefields'];
}

function gridWith(setting: ICatalogBattleSetting): IHexGrid {
  const {
    woods = [],
    lightWoods = [],
    water = [],
    hills = [],
    buildings = [],
    terrain: others = [],
  } = setting;
  const grid = createMinimalGrid(20);
  const hexes = new Map(grid.hexes);
  for (const [coord, terrain] of [
    ...woods.map((at) => [at, TerrainType.HeavyWoods] as const),
    ...lightWoods.map((at) => [at, TerrainType.LightWoods] as const),
    ...water.map(
      ({ q, r, depth = 1 }) => [{ q, r }, waterTerrain(depth)] as const,
    ),
    ...others.map(
      ({ q, r, features }) =>
        [{ q, r }, terrainStringFromFeatures(features)] as const,
    ),
    ...buildings.map(
      ({ q, r, cf }) =>
        [
          { q, r },
          terrainStringFromFeatures([
            {
              type: TerrainType.Building,
              level: 1,
              buildingId: `building-${q},${r}`,
              constructionFactor: cf,
            },
          ]),
        ] as const,
    ),
  ]) {
    const key = `${coord.q},${coord.r}`;
    const hex = hexes.get(key);
    if (!hex) throw new Error(`No hex ${key}`);
    hexes.set(key, { ...hex, terrain });
  }
  for (const { q, r, level = 1 } of hills) {
    const hex = hexes.get(`${q},${r}`);
    if (!hex) throw new Error(`No hex ${q},${r}`);
    hexes.set(`${q},${r}`, { ...hex, elevation: level });
  }
  return { ...grid, hexes };
}

/** The altitude at which aircraft pass in these battles. */
const PASSING_ALTITUDE = 4;

/** Change the held session's units without an event: the fold is stamped as
 * current for the same log, so the next event builds on the change. */
export function editUnits(
  session: InteractiveSession,
  edit: (units: Record<string, IUnitGameState>) => void,
): void {
  const held = session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const units = { ...currentState.units };
  edit(units);
  const edited = { ...currentState, units };
  stampFoldRevision(edited, events);
  held.session = { ...held.session, currentState: edited };
}

/** Change one unit where it stands, as a hit or a loss would have. */
export function changeUnit(
  session: InteractiveSession,
  id: string,
  to: (unit: IUnitGameState) => Partial<IUnitGameState>,
): void {
  editUnits(session, (units) => {
    const unit = units[id];
    units[id] = { ...unit, ...to(unit) };
  });
}

/** Stand the units where the test wants them; deployment picks its own hexes. */
export function place(
  session: InteractiveSession,
  places: Readonly<Record<string, IHexCoordinate>>,
): void {
  editUnits(session, (units) => {
    for (const [id, unit] of Object.entries(units)) {
      units[id] = { ...unit, position: places[id] ?? unit.position };
    }
  });
}

/**
 * Show the aircraft `distance` hexes from their enemy after a flight over it,
 * at altitude 4 or what a lost control roll left of it.
 */
function pose(
  session: InteractiveSession,
  flying: readonly IAdaptedUnit[],
  distance: number,
): void {
  editUnits(session, (units) => {
    for (const { id } of flying) {
      const unit = units[id];
      const enemy = units[id === 'attacker' ? 'target' : 'attacker'];
      if (unit.destroyed || unit.combatState?.kind !== 'aero') continue;
      const { state } = unit.combatState;
      const facing = id === 'attacker' ? Facing.North : Facing.South;
      const position = {
        q: enemy.position.q,
        r: enemy.position.r + (id === 'attacker' ? distance : -distance),
      };
      units[id] = {
        ...unit,
        position,
        facing,
        combatState: {
          kind: 'aero',
          state: {
            ...state,
            altitude: Math.min(PASSING_ALTITUDE, state.altitude),
            currentVelocity: 1,
            nextVelocity: 1,
            offMap: false,
            flight: {
              // Seen from the enemy it passes nearest at `position`.
              path: [position, enemy.position],
              facings: [facing, facing],
              straightHexes: 0,
              thrust: 0,
              thrustInOneHex: 0,
              descent: 0,
            },
          },
        },
      };
    }
  });
}

/** A battle in its first weapon phase, the target `distance` hexes ahead. */
export function catalogBattle(
  attackerSource: string | CatalogUnitFile,
  distance: number,
  targetSource: string | CatalogUnitFile = TARGET,
  optionalRules: readonly string[] = [],
  setting: ICatalogBattleSetting = {},
): ICatalogBattle {
  const { friend, foe } = setting;
  const attacker = adapted(attackerSource, GameSide.Player, 'attacker');
  const target = adapted(targetSource, GameSide.Opponent, 'target');
  const friends = friend ? [adapted(friend, GameSide.Player, 'friend')] : [];
  const foes = [foe ?? []]
    .flat()
    .map((file, index) =>
      adapted(file, GameSide.Opponent, index ? `foe-${index + 1}` : 'foe'),
    );
  const queue: number[] = [];
  let drawn = 0;
  const d6 = (): number => {
    drawn += 1;
    return queue.shift() ?? 3;
  };
  const session = new InteractiveSession(
    20,
    setting.turnLimit ?? 0,
    new SeededRandom(7),
    gridWith(setting),
    [attacker, ...friends],
    [target, ...foes],
    [
      { ...pilot(attacker.id, GameSide.Player), ...setting.attackerPilot },
      { ...pilot(target.id, GameSide.Opponent), ...setting.targetPilot },
      ...friends.map(({ id }) => pilot(id, GameSide.Player)),
      ...foes.map(({ id }) => pilot(id, GameSide.Opponent)),
    ].map((unit) => {
      const abilities = setting.abilities?.[unit.id];
      return abilities ? { ...unit, abilities } : unit;
    }),
    {},
    d6,
    [...optionalRules],
    [...(setting.victoryConditions ?? ['elimination'])],
    7,
    setting.conditions,
    undefined,
    {
      minefields: setting.minefields,
      hidden: { fogOfWar: setting.fogOfWar },
    },
  );
  const reach = (phase: GamePhase): void => {
    let phases = 0;
    do {
      // A battle that has ended stays in its last phase.
      if (phases++ > 10) throw new Error(`The battle never reached ${phase}`);
      session.advancePhase();
    } while (session.getSession().currentState.phase !== phase);
  };
  const at = (id: string) => session.getSession().currentState.units[id];
  const flying = [attacker, target].filter(({ id }) => isInFlight(at(id)));
  // Where aircraft pass is set by hand: this battle is about their fire.
  const nextWeaponPhase = (): void => {
    reach(GamePhase.WeaponAttack);
    if (flying.length > 0) pose(session, flying, distance);
  };
  const gap = (): number =>
    at(attacker.id).position.r - at(target.id).position.r - distance;
  const facesHome = (): boolean =>
    at(attacker.id).facing === Facing.North &&
    at(target.id).facing === Facing.South;
  // Both deploy in one column, ten hexes apart and facing each other. They
  // walk forward until the gap is `distance`; to widen it they turn round
  // (three hexsides), walk, and turn back.
  const walk = (unit: IAdaptedUnit, home: Facing.North | Facing.South) => {
    const { position, facing } = at(unit.id);
    const away = home === Facing.North ? Facing.South : Facing.North;
    const heading = gap() < 0 ? away : home;
    const turning = facing === heading ? 0 : 3;
    // Weather, light and gravity leave fewer hexes in a turn.
    const walkMP = scaleMovementPoints(
      unit.walkMP,
      setting.conditions?.gravity ?? 1,
    );
    const hexCost =
      1 +
      poorVisibilityMovementCost('walk', {
        environmentalConditions: setting.conditions,
      });
    const steps = Math.min(
      Math.abs(gap()),
      Math.max(0, Math.floor((walkMP - turning) / hexCost)),
    );
    session.applyMovement(
      unit.id,
      {
        q: position.q,
        r: position.r + (heading === Facing.North ? -steps : steps),
      },
      heading,
      steps + turning === 0 ? MovementType.Stationary : MovementType.Walk,
    );
  };
  for (
    let turn = 1;
    flying.length === 0 && (gap() !== 0 || !facesHome());
    turn++
  ) {
    if (turn > 10) throw new Error(`Never came ${distance} hexes apart`);
    reach(GamePhase.Movement);
    walk(attacker, Facing.North);
    walk(target, Facing.South);
  }
  nextWeaponPhase();
  return {
    session,
    attacker,
    target,
    nextWeaponPhase,
    load: (dice) => {
      queue.push(...dice);
    },
    fire(weaponIds, dice, modes) {
      const from = session.getSession().events.length;
      session.applyAttack(attacker.id, target.id, [...weaponIds], modes);
      queue.push(...dice);
      drawn = 0;
      session.advancePhase();
      queue.length = 0;
      return {
        events: session.getSession().events.slice(from),
        diceDrawn: drawn,
      };
    },
  };
}

/** Puts a unit of the battle into another, as if it had boarded it. */
export function putAboard(
  battle: InteractiveSession,
  unitId: string,
  carrierId: string,
): void {
  const held = battle as unknown as { session: IGameSession };
  const { [unitId]: unit, ...units } = held.session.currentState.units;
  held.session = {
    ...held.session,
    currentState: {
      ...held.session.currentState,
      units,
      passengers: { [unitId]: { carrierId, room: 0, space: 1, unit: unit! } },
    },
  };
  // Stamps the edited state, so that it is not folded from the log again.
  changeUnit(battle, carrierId, () => ({}));
}
