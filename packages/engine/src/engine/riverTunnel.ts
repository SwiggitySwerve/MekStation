/**
 * River Tunnel, the ready-made sandbox battle of the infantry tunnels: a river
 * with one bridge, an enemy base beyond it, and a tunnel under the water from
 * the hex where the player's first unit starts.
 */
import type { ITunnel } from '@/types/battlefield/Tunnel';
import type { IBattleMissionSetting } from '@/types/scenario/BattleMission';

import {
  type IHexCoordinate,
  type IHexGrid,
  type ITerrainFeature,
  TerrainType,
} from '@/types/gameplay';
import { bunkerAt } from '@/types/gameplay/Bunker';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { createGridWithTerrain } from '@/utils/gameplay/sessionTerrain';

/** Catalog references of the units it is made for, the platoon first. */
export const RIVER_TUNNEL_UNITS = {
  player: [
    'infantry:foot-platoon-rifle',
    'hunchback-hbk-4g',
    'wolverine-wvr-6r',
    'commando-com-2d',
  ],
  opponent: ['centurion-cn9-a', 'jenner-jr7-d', 'commando-com-2d'],
} as const;

/** The base beyond the river is taken by holding it. */
export const RIVER_TUNNEL_MISSION: IBattleMissionSetting = {
  kind: 'base',
  attacker: 'player',
};

const TUNNEL: ITunnel = {
  id: 'river-tunnel',
  name: 'River Tunnel',
  size: 'hatch',
  entrances: [
    // Where the player's first unit starts.
    { q: -2, r: 5 },
    // Two hexes from the base.
    { q: 0, r: -3 },
    // At the far end of the bridge.
    { q: 9, r: -2 },
  ],
};

const RADIUS = 12;
/** The bridge, from the south bank to the north bank. */
const BRIDGE: readonly IHexCoordinate[] = [
  { q: 8, r: 1 },
  { q: 9, r: 0 },
];

/** Hexes `from` to `to` of row `r`. */
const row = (r: number, from: number, to: number): IHexCoordinate[] =>
  Array.from({ length: to - from + 1 }, (_, i) => ({ q: from + i, r }));

const WATER: readonly IHexCoordinate[] = [
  ...row(0, -RADIUS, RADIUS),
  ...row(1, -RADIUS, RADIUS - 1),
  // Two bends, so that it does not run dead straight.
  ...row(-1, 3, 6),
  ...row(2, -9, -5),
];
const LIGHT_WOODS: readonly IHexCoordinate[] = [
  ...row(3, -8, -6),
  ...row(4, -9, -7),
  ...row(3, 2, 4),
  ...row(7, -1, 1),
  ...row(8, -2, 0),
  ...row(-2, -4, -2),
  ...row(-3, -5, -3),
  ...row(-3, 6, 7),
  ...row(-8, 2, 4),
];
const HEAVY_WOODS: readonly IHexCoordinate[] = [
  { q: -8, r: 5 },
  { q: 3, r: 4 },
  { q: -4, r: -2 },
  { q: 7, r: -4 },
  { q: 3, r: -9 },
];
const ROUGH: readonly IHexCoordinate[] = [
  ...row(4, 5, 6),
  ...row(-4, -4, -3),
  ...row(-6, 7, 8),
];

/** Its ground, with the tunnel under it. */
export function riverTunnelGround(): IHexGrid {
  const built = new Map<
    string,
    { coordinate: IHexCoordinate; features: ITerrainFeature[] }
  >();
  const lay = (
    hexes: readonly IHexCoordinate[],
    featuresOf: (hex: IHexCoordinate) => ITerrainFeature[],
  ) => {
    for (const hex of hexes)
      built.set(coordToKey(hex), {
        coordinate: hex,
        features: featuresOf(hex),
      });
  };
  const water: ITerrainFeature = { type: TerrainType.Water, level: 1 };
  lay(WATER, () => [water]);
  lay(BRIDGE, () => [
    water,
    { type: TerrainType.Bridge, level: 1, constructionFactor: 100 },
  ]);
  lay(LIGHT_WOODS, () => [{ type: TerrainType.LightWoods, level: 1 }]);
  lay(HEAVY_WOODS, () => [{ type: TerrainType.HeavyWoods, level: 1 }]);
  lay(ROUGH, () => [{ type: TerrainType.Rough, level: 1 }]);
  lay(TUNNEL.entrances, ({ q, r }) => [bunkerAt(q, r)]);
  return {
    ...createGridWithTerrain(
      hexagonOf(RADIUS),
      // The water lies a level below its banks, so that the bridge is level.
      Array.from(built.values(), (hex) => ({
        ...hex,
        elevation: hex.features[0] === water ? -1 : 0,
      })),
    ),
    tunnels: [TUNNEL],
  };
}
