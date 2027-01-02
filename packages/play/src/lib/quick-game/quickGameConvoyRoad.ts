/** The road a convoy drives on, laid over a scenario's generated map. */
import type { IGeneratedMap, IHexTerrain } from '@/types/gameplay/TerrainTypes';
import type { IQuickGameScenarioConfig } from '@/types/quickgame';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { convoyRoad } from '@/utils/gameplay/convoy/convoy';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { quickGameConvoySide } from './quickGameScenarios';

/**
 * The map with the convoy's road, replacing what grew or stood there. A game
 * without a convoy keeps its map.
 */
export function withConvoyRoad(
  map: IGeneratedMap,
  radius: number,
  config: IQuickGameScenarioConfig | undefined,
  deployRow?: number,
): IGeneratedMap {
  const side = quickGameConvoySide(config);
  if (!side) return map;
  const tiles = new Map<string, IHexTerrain>(
    map.grid.map((tile) => [coordToKey(tile.coordinate), tile]),
  );
  // Generated maps count from a corner; the battle's middle is (radius, radius).
  const keyOf = ({ q, r }: { readonly q: number; readonly r: number }) =>
    coordToKey({ q: q + radius, r: r + radius });
  const road = convoyRoad(
    side,
    hexagonOf(radius),
    (hex) => tiles.get(keyOf(hex))?.elevation,
    deployRow,
  );
  for (const { hex, elevation } of road) {
    const tile = tiles.get(keyOf(hex));
    if (tile)
      tiles.set(keyOf(hex), {
        ...tile,
        elevation,
        features: [{ type: TerrainType.Road, level: 1 }],
      });
  }
  return { ...map, grid: Array.from(tiles.values()) };
}
