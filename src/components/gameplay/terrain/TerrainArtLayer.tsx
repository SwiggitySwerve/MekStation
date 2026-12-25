/**
 * Terrain Art Layer
 *
 * Renders the static terrain background for a single hex:
 * 1. Elevation shading
 * 2. Base terrain art
 * 3. Feature textures (fields, sand, swamp, ...) and roads
 * 4. Secondary terrain art (woods, buildings, rubble)
 * 5. Elevation relief wash
 * 6. Contour edges on elevation transitions
 * 7. Pale inner print edge
 *
 * The layer does NOT render the hex polygon itself; that stays in
 * `HexCell` as the hit-test target.
 */

import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { hexNeighbors } from '@/utils/gameplay/hexMath';
import {
  contourSegmentsFor,
  elevationLookup,
} from '@/utils/terrain/contourEdges';
import { shadingFor } from '@/utils/terrain/elevationShading';

import { hexPath, hexToPixel } from '../HexMapDisplay/renderHelpers';
import { tabletopDirectionForEdge } from '../tabletop/TabletopTile.model';
import {
  TerrainBaseLayer,
  TerrainContourLines,
  TerrainFallbackGroup,
  TerrainFeatureTextureLayer,
  TerrainPrintEdge,
  TerrainReliefWash,
  TerrainSecondaryLayer,
} from './TerrainArtLayer.layers';
import {
  flatFillFor,
  resolveBoardTerrainStack,
  terrainSymbolStateFor,
} from './TerrainArtLayer.model';
import {
  featureTextureTypes,
  hasBridge,
  hasRoadSurface,
  reliefFor,
  roadLinkDirections,
} from './TerrainCartography.model';
import { TerrainRoadNetwork } from './TerrainRoadNetwork';

export interface TerrainArtLayerProps {
  /** The hex being rendered. */
  readonly hex: IHexCoordinate;
  /** The hex's terrain record (features + elevation). May be absent. */
  readonly terrain: IHexTerrain | undefined;
  /**
   * Lookup of every hex terrain on the map, keyed by "q,r". Used to
   * derive contour edges against neighbors.
   */
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  /**
   * If `true`, force fallback to the Phase 1 flat color path.
   * Used by tests and by runtime error handling.
   */
  readonly forceFallback?: boolean;
  /**
   * A set of symbol ids to treat as missing (fallback instead of
   * rendering). Used by tests to exercise the asset-load-failure path.
   */
  readonly missingSymbolIds?: ReadonlySet<string>;
}

export const TerrainArtLayer = React.memo(function TerrainArtLayer({
  hex,
  terrain,
  terrainLookup,
  forceFallback,
  missingSymbolIds,
}: TerrainArtLayerProps): React.ReactElement {
  const { x, y } = hexToPixel(hex);
  const elevation = terrain?.elevation ?? 0;
  const pathD = hexPath(x, y);
  const firstFeature = terrain?.features[0];

  const stack = React.useMemo(
    () => resolveBoardTerrainStack(terrain?.features),
    [terrain],
  );

  const textureTypes = React.useMemo(
    () => featureTextureTypes(terrain?.features),
    [terrain],
  );
  const roadDirections = React.useMemo(
    () =>
      hasRoadSurface(terrain?.features)
        ? roadLinkDirections(hex, terrainLookup)
        : null,
    [hex, terrain, terrainLookup],
  );

  const contours = React.useMemo(() => {
    const neighbors = hexNeighbors(hex);
    // One elevation per side of the hex, from the neighbour across it.
    const neighborElevs = neighbors.map((_, edge) =>
      elevationLookup(neighbors[tabletopDirectionForEdge(edge)], terrainLookup),
    );
    return contourSegmentsFor({ x, y }, elevation, neighborElevs);
  }, [hex, elevation, terrainLookup, x, y]);

  if (forceFallback) {
    return (
      <TerrainFallbackGroup
        hex={hex}
        pathD={pathD}
        fill={flatFillFor(firstFeature) ?? '#f8fafc'}
      />
    );
  }

  const symbolState = terrainSymbolStateFor(
    stack,
    firstFeature,
    missingSymbolIds,
  );

  return (
    <g data-testid={`terrain-art-${hex.q}-${hex.r}`}>
      <path
        d={pathD}
        fill={shadingFor(elevation)}
        data-testid={`terrain-shading-${hex.q}-${hex.r}`}
        data-elevation={elevation}
      />

      <TerrainBaseLayer
        hex={hex}
        x={x}
        y={y}
        stack={stack}
        symbolState={symbolState}
        firstFeature={firstFeature}
        pathD={pathD}
      />
      <TerrainFeatureTextureLayer hex={hex} x={x} y={y} types={textureTypes} />
      {roadDirections && (
        <TerrainRoadNetwork
          hex={hex}
          x={x}
          y={y}
          directions={roadDirections}
          bridge={hasBridge(terrain?.features)}
        />
      )}
      <TerrainSecondaryLayer
        hex={hex}
        x={x}
        y={y}
        stack={stack}
        symbolState={symbolState}
        firstFeature={firstFeature}
        pathD={pathD}
      />
      <TerrainReliefWash
        hex={hex}
        pathD={pathD}
        relief={reliefFor(elevation)}
      />
      <TerrainContourLines hex={hex} contours={contours} />
      <TerrainPrintEdge x={x} y={y} />
    </g>
  );
});
