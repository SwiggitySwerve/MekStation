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
import {
  getCameraFacingExtrusionFaces,
  type IsometricExtrusionFace,
} from './HexMapDisplay.isometricGeometry';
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

interface IVisibleSide {
  readonly face: IsometricExtrusionFace;
  readonly interiorDrop: number;
  readonly fill: string;
}

/** The scene walls and the exposed edge of the ground share one decision
 * about the drop, material and light. A level joint gets no paint. */
export function isometricFacingSides(
  hex: IHexCoordinate,
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
  rotationStep: number,
): readonly IVisibleSide[] {
  const terrain = terrainLookup.get(coordToKey(hex));
  const height = heightOf(terrain);
  const neighbours = hexNeighbors(hex);
  const built = terrain?.features.some(
    ({ type }) => type === TerrainType.Building,
  );
  return getCameraFacingExtrusionFaces(rotationStep).map((face, side) => {
    const across = neighbours[tabletopDirectionForEdge(face.edgeStartIndex)];
    const adjacent = terrainLookup.get(coordToKey(across));
    const drop = Math.max(0, height - heightOf(adjacent));
    return {
      face,
      interiorDrop: adjacent ? drop : 0,
      fill:
        drop > 0
          ? shadeTabletopColor(built ? SCENERY_ROCK : EARTH, SIDE_LIGHT[side])
          : 'none',
    };
  });
}
