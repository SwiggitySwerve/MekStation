import type { IHexCoordinate, IHexTerrain, IUnitToken } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';
import { viewerKnownTokenPosition } from '@/utils/gameplay/viewerTokenVisibility';

import {
  buildIsometricExtrusionFacePoints,
  getCameraFacingExtrusionFaces,
  ISOMETRIC_ELEVATION_UNIT,
  type IsometricExtrusionFace,
} from './HexMapDisplay.isometricGeometry';
import { isometricSideFill } from './HexMapDisplay.isometricMaterial';
import {
  getIsometricTerrainEffectiveHeight,
  isometricDepthKey,
} from './projection';
import { hexToPixel } from './renderHelpers';

const ISOMETRIC_TOKEN_DEPTH_OFFSET = 5;
const ISOMETRIC_DEPTH_SCALE = 10;
const ISOMETRIC_FOREGROUND_DEPTH_BOOST = 1_000_000;

export type IsometricSceneItem =
  | {
      readonly kind: 'hex';
      readonly key: string;
      readonly depthKey: number;
      readonly hex: IHexCoordinate;
    }
  | {
      readonly kind: 'hexExtrusionFace';
      readonly key: string;
      readonly depthKey: number;
      readonly ownerHex: IHexCoordinate;
      readonly face: IsometricExtrusionFace;
      readonly points: string;
      readonly fill: string;
      readonly elevationHeight: number;
      readonly effectiveHeight: number;
      readonly terrainElevation: number;
      readonly rotationStep: number;
    }
  | {
      readonly kind: 'token';
      readonly key: string;
      readonly depthKey: number;
      readonly token: IUnitToken;
      readonly foregroundBoost: boolean;
    };

export function buildIsometricSceneItems({
  isIsometricView,
  renderedHexes,
  tokens,
  terrainLookup,
  rotationStep,
  foregroundUnitIds,
}: {
  readonly isIsometricView: boolean;
  readonly renderedHexes: readonly IHexCoordinate[];
  readonly tokens: readonly IUnitToken[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly rotationStep: number;
  readonly foregroundUnitIds: ReadonlySet<string>;
}): readonly IsometricSceneItem[] {
  if (!isIsometricView) return [];

  const items: IsometricSceneItem[] = [];
  for (const hex of renderedHexes) {
    const terrain = terrainLookup.get(coordToKey(hex));
    const effectiveHeight = terrain
      ? getIsometricTerrainEffectiveHeight({
          elevation: terrain.elevation,
          terrainFeatures: terrain.features,
        })
      : 0;
    const hexDepthKey =
      isometricDepthKey(hex, terrainLookup, rotationStep) *
      ISOMETRIC_DEPTH_SCALE;
    if (effectiveHeight > 0) {
      const center = hexToPixel(hex);
      const faces = getCameraFacingExtrusionFaces(rotationStep);
      faces.forEach((face, faceIndex) => {
        items.push({
          kind: 'hexExtrusionFace',
          key: `hex-extrusion-${coordToKey(hex)}-${face.id}`,
          depthKey: hexDepthKey - (faces.length - faceIndex),
          ownerHex: hex,
          face,
          points: buildIsometricExtrusionFacePoints({
            ...center,
            face,
            height: effectiveHeight * ISOMETRIC_ELEVATION_UNIT,
            rotationStep,
          }),
          fill: isometricSideFill({
            hex,
            terrainLookup,
            edge: face.edgeStartIndex,
            side: faceIndex,
          }),
          elevationHeight: effectiveHeight * ISOMETRIC_ELEVATION_UNIT,
          effectiveHeight,
          terrainElevation: terrain?.elevation ?? 0,
          rotationStep,
        });
      });
    }
    items.push({
      kind: 'hex',
      key: `hex-${coordToKey(hex)}`,
      depthKey: hexDepthKey,
      hex,
    });
  }

  for (const token of tokens) {
    // A contact with no known hex has no place in the scene.
    const displayPosition = viewerKnownTokenPosition(token);
    if (!displayPosition) continue;
    const foregroundBoost = foregroundUnitIds.has(token.unitId);
    const depthKey =
      isometricDepthKey(displayPosition, terrainLookup, rotationStep) *
        ISOMETRIC_DEPTH_SCALE +
      ISOMETRIC_TOKEN_DEPTH_OFFSET +
      (foregroundBoost ? ISOMETRIC_FOREGROUND_DEPTH_BOOST : 0);
    items.push({
      kind: 'token',
      key: `token-${token.unitId}`,
      depthKey,
      token,
      foregroundBoost,
    });
  }

  return items.sort((a, b) => {
    if (a.depthKey !== b.depthKey) return a.depthKey - b.depthKey;
    return a.key.localeCompare(b.key);
  });
}
