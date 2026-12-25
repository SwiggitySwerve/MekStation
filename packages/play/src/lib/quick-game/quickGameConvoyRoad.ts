/** The road a convoy drives on, laid over a scenario's generated map. */
import type { IGeneratedMap, IHexTerrain } from '@/types/gameplay/TerrainTypes';
import type { IQuickGameScenarioConfig } from '@/types/quickgame';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import {
  OPPONENT_DEPLOY_ROW,
  PLAYER_DEPLOY_ROW,
} from '@/utils/gameplay/deployRows';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { quickGameConvoySide } from './quickGameScenarios';

/**
 * The map with a road along the row the trucks start on and from its middle to
 * the far edge, replacing what grew or stood there. Each road hex is brought to
 * within one level of the last, the most a vehicle climbs. A game without a
 * convoy keeps its map.
 */
export function withConvoyRoad(
  map: IGeneratedMap,
  radius: number,
  config: IQuickGameScenarioConfig | undefined,
): IGeneratedMap {
  const side = quickGameConvoySide(config);
  if (!side) return map;
  const tiles = new Map<string, IHexTerrain>(
    map.grid.map((tile) => [coordToKey(tile.coordinate), tile]),
  );
  // Generated maps count from a corner; the battle's middle is (radius, radius).
  const pave = (q: number, r: number, from?: number): number | undefined => {
    const key = coordToKey({ q: q + radius, r: r + radius });
    const tile = tiles.get(key);
    if (!tile) return from;
    const elevation =
      from === undefined
        ? tile.elevation
        : Math.min(from + 1, Math.max(from - 1, tile.elevation));
    tiles.set(key, {
      ...tile,
      elevation,
      features: [{ type: TerrainType.Road, level: 1 }],
    });
    return elevation;
  };

  const start = side === 'player' ? PLAYER_DEPLOY_ROW : OPPONENT_DEPLOY_ROW;
  const middle = pave(0, start);
  for (const step of [-1, 1]) {
    let level = middle;
    for (let q = step; Math.abs(q) <= radius; q += step)
      level = pave(q, start, level);
  }
  const ahead = -Math.sign(start);
  let level = middle;
  for (let r = start + ahead; Math.abs(r) <= radius; r += ahead)
    level = pave(0, r, level);
  return { ...map, grid: Array.from(tiles.values()) };
}
