/**
 * Street-scale Tabletop board for `/e2e/tactical-map?scenario=tabletop-urban`.
 *
 * A radius-14 board (631 playable hexes) where every hex is described: a
 * gridded city core of 1-3 level buildings between roads, two hills, wooded
 * belts on the flanks and a river across the north-west. Twelve miniatures a
 * side stand in the streets and woods, all visible. The terrain is a pure
 * function of the axial coordinate, so the board is identical on every run
 * and in every browser; it exists to give pan/zoom evidence a realistic load.
 */
import type {
  IHexCoordinate,
  IHexTerrain,
  IUnitToken,
  MapProjectionMode,
} from '@/types/gameplay';

import { Facing, GameSide, TerrainType } from '@/types/gameplay';
import { hexDistance, hexesInRange } from '@/utils/gameplay/hexMath';

import {
  createTacticalMapGameStateForTokens,
  createTacticalMapMechToken,
} from './tactical-map.fixture-helpers';

export const TACTICAL_MAP_TABLETOP_URBAN_SCENARIO = 'tabletop-urban';

/** `&view=play` opens the same board as a player would: Tabletop, no labels. */
export const TACTICAL_MAP_TABLETOP_URBAN_PLAY_VIEW = 'play';

export const tacticalMapTabletopUrbanRadius = 14;

interface IHill {
  readonly center: IHexCoordinate;
  readonly height: number;
}

const HILLS: readonly IHill[] = [
  { center: { q: -9, r: 3 }, height: 3 },
  { center: { q: 8, r: -7 }, height: 2 },
];

const CITY_CORE_RADIUS = 6;

/** Small integer hash so feature variety needs no random source. */
function cellHash({ q, r }: IHexCoordinate): number {
  return (((q * 73856093) ^ (r * 19349663)) >>> 0) % 997;
}

function hillElevation(coordinate: IHexCoordinate): number {
  return HILLS.reduce(
    (highest, hill) =>
      Math.max(highest, hill.height - hexDistance(coordinate, hill.center)),
    0,
  );
}

/** The river runs along s = 9..10 (q + r = -9..-10) in the north-west. */
function isRiver({ q, r }: IHexCoordinate): boolean {
  const s = -q - r;
  return (s === 9 || s === 10) && q <= 2;
}

function isRoad({ q, r }: IHexCoordinate): boolean {
  return q % 3 === 0 || r % 3 === 0;
}

function features(coordinate: IHexCoordinate): IHexTerrain['features'] {
  const hash = cellHash(coordinate);

  if (isRiver(coordinate)) {
    return [{ type: TerrainType.Water, level: hash % 3 === 0 ? 2 : 1 }];
  }
  if (hexDistance(coordinate, { q: 0, r: 0 }) <= CITY_CORE_RADIUS) {
    if (isRoad(coordinate)) return [{ type: TerrainType.Road, level: 0 }];
    return [{ type: TerrainType.Building, level: (hash % 3) + 1 }];
  }
  if (coordinate.q <= -7 || coordinate.q >= 9) {
    if (hash % 5 === 0) return [{ type: TerrainType.Clear, level: 0 }];
    return [
      hash % 3 === 0
        ? { type: TerrainType.HeavyWoods, level: 2 }
        : { type: TerrainType.LightWoods, level: 1 },
    ];
  }
  if (hash % 11 === 0) return [{ type: TerrainType.Rough, level: 1 }];
  if (hash % 13 === 0) return [{ type: TerrainType.Rubble, level: 1 }];
  if (isRoad(coordinate) && hash % 2 === 0) {
    return [{ type: TerrainType.Pavement, level: 0 }];
  }
  return [{ type: TerrainType.Clear, level: 0 }];
}

export function buildTacticalMapTabletopUrbanHexTerrain(): readonly IHexTerrain[] {
  return hexesInRange({ q: 0, r: 0 }, tacticalMapTabletopUrbanRadius).map(
    (coordinate) => {
      const hexFeatures = features(coordinate);
      const water = hexFeatures.find((f) => f.type === TerrainType.Water);
      return {
        coordinate,
        elevation: water ? -water.level : hillElevation(coordinate),
        features: hexFeatures,
      };
    },
  );
}

export const tacticalMapTabletopUrbanHexTerrain =
  buildTacticalMapTabletopUrbanHexTerrain();

interface IMiniature {
  readonly unitId: string;
  readonly name: string;
  readonly designation: string;
  readonly position: IHexCoordinate;
}

/** Player lance-and-a-half pushing in from the south, on roads and in woods. */
const PLAYER_MINIATURES: readonly IMiniature[] = [
  {
    unitId: 'p-atlas',
    name: 'Atlas AS7-D',
    designation: 'AS7',
    position: { q: 0, r: 6 },
  },
  {
    unitId: 'p-marauder',
    name: 'Marauder MAD-3R',
    designation: 'MAD',
    position: { q: 3, r: 3 },
  },
  {
    unitId: 'p-warhammer',
    name: 'Warhammer WHM-6R',
    designation: 'WHM',
    position: { q: -3, r: 6 },
  },
  {
    unitId: 'p-archer',
    name: 'Archer ARC-2R',
    designation: 'ARC',
    position: { q: 6, r: 0 },
  },
  {
    unitId: 'p-griffin',
    name: 'Griffin GRF-1N',
    designation: 'GRF',
    position: { q: 3, r: 6 },
  },
  {
    unitId: 'p-wolverine',
    name: 'Wolverine WVR-6R',
    designation: 'WVR',
    position: { q: -6, r: 9 },
  },
  {
    unitId: 'p-phoenix-hawk',
    name: 'Phoenix Hawk PXH-1',
    designation: 'PXH',
    position: { q: 9, r: 1 },
  },
  {
    unitId: 'p-jenner',
    name: 'Jenner JR7-D',
    designation: 'JR7',
    position: { q: 10, r: -2 },
  },
  {
    unitId: 'p-commando',
    name: 'Commando COM-2D',
    designation: 'COM',
    position: { q: 0, r: 3 },
  },
  {
    unitId: 'p-centurion',
    name: 'Centurion CN9-A',
    designation: 'CN9',
    position: { q: 6, r: 3 },
  },
  {
    unitId: 'p-trebuchet',
    name: 'Trebuchet TBT-5N',
    designation: 'TBT',
    position: { q: 2, r: 9 },
  },
  {
    unitId: 'p-hunchback',
    name: 'Hunchback HBK-4G',
    designation: 'HBK',
    position: { q: -3, r: 3 },
  },
];

/** Opposing force holding the north of the city and the western woods. */
const OPPONENT_MINIATURES: readonly IMiniature[] = [
  {
    unitId: 'o-battlemaster',
    name: 'BattleMaster BLR-1G',
    designation: 'BLR',
    position: { q: 0, r: -6 },
  },
  {
    unitId: 'o-stalker',
    name: 'Stalker STK-3F',
    designation: 'STK',
    position: { q: -3, r: -3 },
  },
  {
    unitId: 'o-thunderbolt',
    name: 'Thunderbolt TDR-5S',
    designation: 'TDR',
    position: { q: 3, r: -6 },
  },
  {
    unitId: 'o-catapult',
    name: 'Catapult CPLT-C1',
    designation: 'CPL',
    position: { q: 8, r: -7 },
  },
  {
    unitId: 'o-rifleman',
    name: 'Rifleman RFL-3N',
    designation: 'RFL',
    position: { q: -6, r: 0 },
  },
  {
    unitId: 'o-shadow-hawk',
    name: 'Shadow Hawk SHD-2H',
    designation: 'SHD',
    position: { q: 0, r: -3 },
  },
  {
    unitId: 'o-vindicator',
    name: 'Vindicator VND-1R',
    designation: 'VND',
    position: { q: -9, r: 3 },
  },
  {
    unitId: 'o-enforcer',
    name: 'Enforcer ENF-4R',
    designation: 'ENF',
    position: { q: -10, r: 2 },
  },
  {
    unitId: 'o-locust',
    name: 'Locust LCT-1V',
    designation: 'LCT',
    position: { q: 3, r: -9 },
  },
  {
    unitId: 'o-wasp',
    name: 'Wasp WSP-1A',
    designation: 'WSP',
    position: { q: -12, r: 6 },
  },
  {
    unitId: 'o-dervish',
    name: 'Dervish DV-6M',
    designation: 'DV6',
    position: { q: 6, r: -3 },
  },
  {
    unitId: 'o-crab',
    name: 'Crab CRB-20',
    designation: 'CRB',
    position: { q: -3, r: 0 },
  },
];

const SELECTED_UNIT_ID = 'p-atlas';

export const tacticalMapTabletopUrbanTokens: readonly IUnitToken[] = [
  ...PLAYER_MINIATURES.map((mini) =>
    createTacticalMapMechToken({
      ...mini,
      side: GameSide.Player,
      facing: Facing.North,
      isSelected: mini.unitId === SELECTED_UNIT_ID,
      isValidTarget: false,
    }),
  ),
  ...OPPONENT_MINIATURES.map((mini) =>
    createTacticalMapMechToken({
      ...mini,
      side: GameSide.Opponent,
      facing: Facing.South,
    }),
  ),
];

export const tacticalMapTabletopUrbanSelectedHex = PLAYER_MINIATURES.find(
  (mini) => mini.unitId === SELECTED_UNIT_ID,
)!.position;

export const tacticalMapTabletopUrbanCombatState =
  createTacticalMapGameStateForTokens(tacticalMapTabletopUrbanTokens);

interface ITabletopUrbanViewProps {
  readonly projectionMode: MapProjectionMode | undefined;
  readonly showCoordinates: boolean;
}

/**
 * Map view props for the harness. Only `tabletop-urban` with `view=play`
 * differs; every other query keeps the default projection and coordinates.
 */
export function tacticalMapTabletopUrbanViewProps(
  scenario: string,
  view: string | undefined,
): ITabletopUrbanViewProps {
  if (
    scenario === TACTICAL_MAP_TABLETOP_URBAN_SCENARIO &&
    view === TACTICAL_MAP_TABLETOP_URBAN_PLAY_VIEW
  ) {
    return { projectionMode: 'tabletop', showCoordinates: false };
  }
  return { projectionMode: undefined, showCoordinates: true };
}
