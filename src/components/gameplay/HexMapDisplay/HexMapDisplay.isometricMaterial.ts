/** Earth and stone for the exposed sides of the isometric map.
 * @spec docs/features/playing-a-battle.md
 */
import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';
import { coordToKey, hexNeighbors } from '@/utils/gameplay/hexMath';

import { SCENERY_ROCK } from '../tabletop/sceneryPalette';
import { shadeTabletopColor } from '../tabletop/tabletopColor';
import { tabletopDirectionForEdge } from '../tabletop/TabletopTile.model';
import { surfaceKindFor } from '../tabletop/TabletopTile.surface';
import { terrainInk } from '../tabletop/terrainInk';
import { getIsometricTerrainEffectiveHeight } from './projection';

const EARTH = surfaceKindFor([{ type: TerrainType.Mud, level: 1 }]).fill;
/** Light on the two camera-facing sides, in the order the scene lists them.
 * Both stay darker than the ground above, so a step reads as a drop. */
const SIDE_LIGHT = [0.6, 0.76] as const;

export const LEVEL_LINE_FILL = terrainInk.rough.dark;
export const LEVEL_LINE_INK = shadeTabletopColor(terrainInk.mud.dark, 0.7);

function heightOf(terrain: IHexTerrain | undefined): number {
  return terrain
    ? getIsometricTerrainEffectiveHeight({
        elevation: terrain.elevation,
        terrainFeatures: terrain.features,
      })
    : 0;
}

/**
 * Colour of one side. A side with no drop to the hex across it gets no paint:
 * a turned camera shows these sides too, and earth there would invent a cliff.
 */
export function isometricSideFill({
  hex,
  terrainLookup,
  edge,
  side,
}: {
  readonly hex: IHexCoordinate;
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly edge: number;
  readonly side: number;
}): string {
  const terrain = terrainLookup.get(coordToKey(hex));
  const across = hexNeighbors(hex)[tabletopDirectionForEdge(edge)];
  if (heightOf(terrainLookup.get(coordToKey(across))) >= heightOf(terrain)) {
    return 'none';
  }
  const built = terrain?.features.some(
    ({ type }) => type === TerrainType.Building,
  );
  return shadeTabletopColor(built ? SCENERY_ROCK : EARTH, SIDE_LIGHT[side]);
}
