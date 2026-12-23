/**
 * Switchback Pass landscape: a ridge along the north edge with a road that
 * zigzags down it, a west spur and an east knoll framing an open center lane,
 * three small pockets of woods and a creek across the south with a road ford.
 * @spec openspec/changes/add-guided-battle-demo/specs/tactical-map-interface/spec.md
 */
import {
  TerrainType,
  type IHexCoordinate,
  type IHexTerrain,
  type ITerrainFeature,
} from '@/types/gameplay';
import { coordToKey, hexesInRange } from '@/utils/gameplay/hexMath';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };

/** Down the ridge in two switchbacks, through the center, across the ford. */
const ROAD: readonly IHexCoordinate[] = [
  { q: 2, r: -6 },
  { q: 1, r: -5 },
  { q: 0, r: -4 },
  { q: -1, r: -3 },
  { q: 0, r: -3 },
  { q: 1, r: -3 },
  { q: 0, r: -2 },
  { q: 0, r: -1 },
  { q: 0, r: 0 },
  { q: 0, r: 1 },
  { q: 0, r: 2 },
  { q: 0, r: 3 },
  { q: 0, r: 4 },
  { q: 0, r: 5 },
  { q: 0, r: 6 },
];

const CREEK: readonly IHexCoordinate[] = [
  { q: -6, r: 6 },
  { q: -5, r: 6 },
  { q: -4, r: 5 },
  { q: -3, r: 5 },
  { q: -2, r: 4 },
  { q: -1, r: 4 },
  { q: 1, r: 3 },
  { q: 2, r: 2 },
  { q: 3, r: 2 },
  { q: 4, r: 1 },
  { q: 5, r: 1 },
  { q: 6, r: 0 },
];

const LIGHT_WOODS: readonly IHexCoordinate[] = [
  // West pocket behind the friendly line.
  { q: -4, r: 0 },
  { q: -5, r: 1 },
  // South pocket by the creek.
  { q: -1, r: 3 },
  { q: -2, r: 3 },
  // East pocket under the ridge.
  { q: 3, r: -3 },
  { q: 4, r: -3 },
  // Far bank.
  { q: 1, r: 4 },
  { q: 2, r: 3 },
];

const HEAVY_WOODS: readonly IHexCoordinate[] = [{ q: 4, r: -4 }];

const ROUGH: readonly IHexCoordinate[] = [
  { q: -1, r: -4 },
  { q: 2, r: -5 },
];

/** Raised shoulders either side of the lane. */
const SPURS: readonly IHexCoordinate[] = [
  { q: -3, r: -1 },
  { q: -2, r: -2 },
  { q: -4, r: -1 },
  { q: 3, r: 0 },
  { q: 4, r: 0 },
  { q: 4, r: -1 },
];

function keys(coords: readonly IHexCoordinate[]): ReadonlySet<string> {
  return new Set(coords.map(coordToKey));
}

const ROAD_KEYS = keys(ROAD);
const CREEK_KEYS = keys(CREEK);
const LIGHT_KEYS = keys(LIGHT_WOODS);
const HEAVY_KEYS = keys(HEAVY_WOODS);
const ROUGH_KEYS = keys(ROUGH);
const SPUR_KEYS = keys(SPURS);

/** Screen row in half-hex units: negative is north, zero is the center lane. */
function row(coord: IHexCoordinate): number {
  return 2 * coord.r + coord.q;
}

function elevationAt(coord: IHexCoordinate): number {
  const y = row(coord);
  if (y <= -9) return 2;
  if (y <= -7 || SPUR_KEYS.has(coordToKey(coord))) return 1;
  return 0;
}

function featuresAt(coord: IHexCoordinate): readonly ITerrainFeature[] {
  const key = coordToKey(coord);
  if (ROAD_KEYS.has(key)) return [{ type: TerrainType.Road, level: 0 }];
  if (CREEK_KEYS.has(key)) return [{ type: TerrainType.Water, level: 1 }];
  if (HEAVY_KEYS.has(key)) return [{ type: TerrainType.HeavyWoods, level: 1 }];
  if (LIGHT_KEYS.has(key)) return [{ type: TerrainType.LightWoods, level: 1 }];
  if (ROUGH_KEYS.has(key)) return [{ type: TerrainType.Rough, level: 1 }];
  return [];
}

/** Every hex on a board of `radius`; the larger board shows more of the same valley. */
export function switchbackPassTerrain(radius: number): readonly IHexTerrain[] {
  return hexesInRange(ORIGIN, radius).map((coordinate) => ({
    coordinate: { q: coordinate.q, r: coordinate.r },
    elevation: elevationAt(coordinate),
    features: featuresAt(coordinate),
  }));
}
