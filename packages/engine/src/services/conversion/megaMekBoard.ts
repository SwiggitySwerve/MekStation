/**
 * Reads a MegaMek `.board` file and cuts our hexagonal map from its middle.
 * Citations are `file:line` at MegaMek 48fcb2f64, under
 * `megamek/src/megamek/common`.
 */
import type { IImportedBoard } from '@/types/encounter';
import type { IHexCoordinate } from '@/types/gameplay';

import { Facing } from '@/types/gameplay';
import {
  TerrainType,
  type IHexTerrain,
  type ITerrainFeature,
} from '@/types/gameplay/TerrainTypes';
import { trenchFits } from '@/utils/gameplay/fieldWorks';
import { coordToKey, hexDistance, hexNeighbor } from '@/utils/gameplay/hexMath';
import {
  BOARD_NAME_LIMIT,
  BOARD_SIDE_LIMIT,
  importedBoardError,
} from '@/utils/gameplay/importedBoard';
import { SUPPORTED_MAP_RADII } from '@/utils/gameplay/mapRadii';

/** One `name:level[:exits]` entry (units/Terrain.java:117-138). */
interface IBoardTerrain {
  readonly level: number;
  readonly exits: number;
}

interface IBoardHex {
  readonly coordinate: IHexCoordinate;
  readonly elevation: number;
  readonly terrain: ReadonlyMap<string, IBoardTerrain>;
}

/** Terrain whose level MekStation reads the way MegaMek writes it. */
const SAME_LEVEL: Readonly<Record<string, TerrainType>> = {
  water: TerrainType.Water, // depth, 0 included (units/Terrains.java:41)
  rough: TerrainType.Rough, // 2 is ultra rough
  rubble: TerrainType.Rubble, // 6 is ultra rubble
  heavy_industrial: TerrainType.HeavyIndustrial, // height (Terrains.java:666)
  road: TerrainType.Road, // 3 dirt, 4 gravel (Terrains.java:67-70)
  snow: TerrainType.Snow, // 2 is deep
};

/** Terrain that is only there or not there. */
const PRESENCE: Readonly<Record<string, TerrainType>> = {
  pavement: TerrainType.Pavement,
  sand: TerrainType.Sand,
  mud: TerrainType.Mud,
  ice: TerrainType.Ice,
  planted_fields: TerrainType.PlantedField,
  fortified: TerrainType.Trench,
};

/**
 * Entries with no rule of their own: details of other terrain, pictures, and
 * what MegaMek works out itself (units/Terrains.java:188-251, 318-320).
 */
const DETAILS = new Set([
  'bldg_cf',
  'bldg_elev',
  'bldg_basement_type',
  'bldg_base_collapsed',
  'bridge_cf',
  'bridge_elev',
  'bridge_repaired',
  'fuel_tank_cf',
  'fuel_tank_elev',
  'fuel_tank_magn',
  'bldg_class',
  'bldg_armor',
  'foliage_elev',
  'fluff',
  'bldg_fluff',
  'road_fluff',
  'ground_fluff',
  'water_fluff',
  'arms',
  'legs',
  'metal_deposit',
  'cliff_top',
  'cliff_bottom',
  'incline_top',
  'incline_bottom',
  'incline_high_top',
  'incline_high_bottom',
]);

/** Construction Factor of a building the file gives none (BuildingType.java:40-45). */
const DEFAULT_CF: Readonly<Record<number, number>> = {
  1: 15,
  2: 40,
  3: 90,
  4: 120,
  5: 120,
};

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };

/**
 * MegaMek's columns are flat-topped with the odd ones (from 0) half a hex
 * lower (board/Coords.java:329-352), so its directions 0-5 are our facings.
 */
function toAxial(column: number, row: number): IHexCoordinate {
  return { q: column, r: row - Math.floor(column / 2) };
}

function parseTerrain(
  text: string,
  line: number,
): ReadonlyMap<string, IBoardTerrain> {
  const terrain = new Map<string, IBoardTerrain>();
  for (const entry of text.split(';')) {
    if (!entry) continue;
    const [name = '', level = '', exits = '0'] = entry.split(':');
    if (!/^-?\d+$/.test(level) || !/^\d+$/.test(exits))
      throw new Error(`Line ${line} has terrain that cannot be read.`);
    // A repeated name replaces the earlier one (Hex.java addTerrain);
    // `elevator` is the old name (units/Terrains.java:576-578).
    terrain.set(name === 'elevator' ? 'solaris_elevator' : name, {
      level: Number(level),
      exits: Number(exits),
    });
  }
  return terrain;
}

/**
 * The file's hexes in file order. A hex's place is its position in that order,
 * not the number written on its line (board/Board.java:1211-1222).
 */
function readHexes(content: string): {
  readonly width: number;
  readonly height: number;
  readonly hexes: readonly IBoardHex[];
} {
  let width = 0;
  let height = 0;
  const hexes: IBoardHex[] = [];

  for (const [index, text] of content.split(/\r?\n/).entries()) {
    const line = index + 1;
    // `#` starts a comment and `"` quotes a string (board/Board.java:1183-1186).
    const tokens = (text.match(/"[^"]*"|#.*|[^\s"#]+/g) ?? []).filter(
      (token) => !token.startsWith('#'),
    );
    const keyword = tokens[0]?.toLowerCase();
    if (keyword === 'end') break;
    if (keyword === 'size') {
      width = Number(tokens[1]);
      height = Number(tokens[2]);
      const fits = (side: number) =>
        Number.isInteger(side) && side > 0 && side <= BOARD_SIDE_LIMIT;
      if (!fits(width) || !fits(height))
        throw new Error('The size line of this board cannot be read.');
    }
    if (keyword !== 'hex') continue;
    if (!width)
      throw new Error('This board has no size line before its hexes.');
    if (hexes.length >= width * height)
      throw new Error('This board has more hexes than its size line allows.');
    const [, , elevation = '', terrain = '""'] = tokens;
    if (!/^-?\d+$/.test(elevation))
      throw new Error(`Line ${line} has a hex level that cannot be read.`);
    hexes.push({
      coordinate: toAxial(
        hexes.length % width,
        Math.floor(hexes.length / width),
      ),
      elevation: Number(elevation),
      terrain: parseTerrain(terrain.replace(/^"|"$/g, ''), line),
    });
  }

  if (!width)
    throw new Error('This is not a MegaMek board file: it has no size line.');
  return { width, height, hexes };
}

/**
 * One id for each footprint. Buildings join only where their exits say so
 * (units/BuildingTerrain.java:150-157), visited row by row
 * (board/Board.java:437-448).
 */
function footprintIds(
  hexes: readonly IBoardHex[],
  name: 'building' | 'fuel_tank',
): ReadonlyMap<string, string> {
  const byKey = new Map(hexes.map((h) => [coordToKey(h.coordinate), h]));
  const ids = new Map<string, string>();
  for (const [index, start] of hexes.entries()) {
    if (!start.terrain.has(name)) continue;
    const queue = [start];
    for (const hex of queue) {
      const key = coordToKey(hex.coordinate);
      if (ids.has(key)) continue;
      ids.set(key, `${name}-${index}`);
      const { exits } = hex.terrain.get(name)!;
      for (let direction = 0; direction < 6; direction++) {
        if (!(exits & (1 << direction))) continue;
        const next = byKey.get(
          coordToKey(hexNeighbor(hex.coordinate, direction as Facing)),
        );
        if (next?.terrain.has(name)) queue.push(next);
      }
    }
  }
  return ids;
}

/** The height of the ground under the water (Hex.java:387-389). */
function floorOf(hex: IBoardHex): number {
  return hex.elevation - (hex.terrain.get('water')?.level ?? 0);
}

/**
 * Cliff edges count only where the floor drops 1 or 2 levels that way
 * (board/Board.java:618-641).
 */
function cliffTopExits(
  hex: IBoardHex,
  byKey: ReadonlyMap<string, IBoardHex>,
): readonly number[] {
  const mask = hex.terrain.get('cliff_top')?.exits ?? 0;
  return [0, 1, 2, 3, 4, 5].filter((direction) => {
    if (!(mask & (1 << direction))) return false;
    const next = byKey.get(
      coordToKey(hexNeighbor(hex.coordinate, direction as Facing)),
    );
    const drop = next && floorOf(hex) - floorOf(next);
    return drop === 1 || drop === 2;
  });
}

interface INotes {
  readonly leftOut: Set<string>;
  readonly simplified: Set<string>;
}

/** The feature for one terrain entry, or none when it is left out or a detail. */
function featureFor(
  name: string,
  { level }: IBoardTerrain,
  hex: IBoardHex,
  ids: Readonly<Record<'building' | 'fuel_tank', ReadonlyMap<string, string>>>,
  notes: INotes,
): ITerrainFeature | undefined {
  const detail = (key: string) => hex.terrain.get(key)?.level;
  const leaveOut = (what: string) => {
    notes.leftOut.add(what);
    return undefined;
  };
  const sameLevel = SAME_LEVEL[name];
  if (sameLevel) return { type: sameLevel, level: Math.max(0, level) };
  const presence = PRESENCE[name];
  if (presence) return { type: presence, level: 1 };

  switch (name) {
    case 'woods':
      if (level >= 3) notes.simplified.add('ultra heavy woods as heavy woods');
      if (detail('foliage_elev') === 1)
        notes.simplified.add('low woods as woods of normal height');
      return {
        type: level === 1 ? TerrainType.LightWoods : TerrainType.HeavyWoods,
        level: 1,
      };
    case 'jungle':
      if (detail('foliage_elev') === 1)
        notes.simplified.add('low jungle as jungle of normal height');
      return {
        type: TerrainType.Jungle,
        level: Math.min(3, Math.max(1, level)),
      };
    case 'swamp':
      if (level > 1) notes.simplified.add('quicksand as swamp');
      return { type: TerrainType.Swamp, level: 1 };
    case 'fire':
      if (level > 1) notes.simplified.add('inferno fire as fire');
      return { type: TerrainType.Fire, level: 1 };
    case 'smoke':
      // 1 light, 2 heavy; the rest is chaff and laser-inhibiting smoke.
      return level === 1 || level === 2
        ? { type: TerrainType.Smoke, level }
        : leaveOut('special smoke');
    case 'building': {
      const elevation = detail('bldg_elev') ?? 0;
      // MegaMek refuses a building without one (Hex.java:877-883).
      if (elevation <= 0) return leaveOut('buildings without a height');
      if (detail('bldg_class'))
        leaveOut('hangar, fortress and gun emplacement rules');
      if (detail('bldg_armor')) leaveOut('building armor');
      return {
        type: TerrainType.Building,
        level: elevation,
        constructionFactor: detail('bldg_cf') ?? DEFAULT_CF[level] ?? 15,
        buildingId: ids.building.get(coordToKey(hex.coordinate)),
      };
    }
    case 'fuel_tank': {
      const elevation = detail('fuel_tank_elev') ?? 0;
      if (elevation <= 0) return leaveOut('fuel tanks without a height');
      return {
        type: TerrainType.Building,
        level: elevation,
        constructionFactor: detail('fuel_tank_cf') ?? DEFAULT_CF[level] ?? 15,
        fuelTankElevation: elevation,
        fuelTankId: ids.fuel_tank.get(coordToKey(hex.coordinate)),
        fuelTankMagnitude: detail('fuel_tank_magn'),
      };
    }
    case 'bridge':
      // Our bridge level is the deck's height over the hex level.
      return {
        type: TerrainType.Bridge,
        level: Math.max(0, detail('bridge_elev') ?? 0),
        constructionFactor: detail('bridge_cf') ?? DEFAULT_CF[level] ?? 15,
      };
    default:
      return DETAILS.has(name) ? undefined : leaveOut(name.replace(/_/g, ' '));
  }
}

/** The largest map that fits, allowing one column or row the file lacks. */
function radiusFor(width: number, height: number): number {
  const room = Math.min(width, height) + 1;
  const radius = [...SUPPORTED_MAP_RADII]
    .reverse()
    .find((r) => 2 * r + 1 <= room);
  if (radius === undefined)
    throw new Error(
      `This board is ${width}x${height}. A board needs at least 10 hexes each way.`,
    );
  return radius;
}

/**
 * The encounter board in a `.board` file: the hexes within the radius of its
 * middle hex. Throws an Error with a sentence for the player.
 */
export function parseMegaMekBoard(
  content: string,
  fileName: string,
): IImportedBoard {
  const { width, height, hexes } = readHexes(content);
  const radius = radiusFor(width, height);
  const center = toAxial(Math.floor(width / 2), Math.floor(height / 2));
  const byKey = new Map(hexes.map((h) => [coordToKey(h.coordinate), h]));
  const ids = {
    building: footprintIds(hexes, 'building'),
    fuel_tank: footprintIds(hexes, 'fuel_tank'),
  };
  const notes: INotes = { leftOut: new Set(), simplified: new Set() };
  const kept: IHexTerrain[] = [];
  let inside = 0;

  // A hex the file does not list stays plain (board/Board.java:1261-1266).
  for (let row = 0; row < height; row++) {
    for (let column = 0; column < width; column++) {
      const at = toAxial(column, row);
      const coordinate = { q: at.q - center.q, r: at.r - center.r };
      if (hexDistance(coordinate, ORIGIN) > radius) continue;
      inside++;
      const hex = byKey.get(coordToKey(at));
      if (!hex) continue;
      const found = Array.from(hex.terrain).flatMap(
        ([name, terrain]) => featureFor(name, terrain, hex, ids, notes) ?? [],
      );
      const features = trenchFits(found)
        ? found
        : found.filter(({ type }) => type !== TerrainType.Trench);
      if (features.length < found.length)
        notes.leftOut.add('trenches in water, roads, pavement or buildings');
      const exits = cliffTopExits(hex, byKey);
      if (exits.length > 0) {
        const [first = { type: TerrainType.Clear, level: 0 }] = features;
        features[0] = { ...first, cliffTopExits: exits };
      }
      if (hex.elevation === 0 && features.length === 0) continue;
      kept.push({ coordinate, elevation: hex.elevation, features });
    }
  }

  const board: IImportedBoard = {
    name:
      fileName
        .replace(/\.board$/i, '')
        .trim()
        .slice(0, BOARD_NAME_LIMIT) || 'Board',
    radius,
    width,
    height,
    hexesOutside: width * height - inside,
    hexes: kept,
    leftOut: Array.from(notes.leftOut).sort(),
    simplified: Array.from(notes.simplified).sort(),
  };
  const error = importedBoardError(board);
  if (error) throw new Error(error);
  return board;
}
