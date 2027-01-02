/**
 * Terrain Art Layer
 *
 * Renders the static terrain background for a single hex:
 * 1. Elevation shading
 * 2. Shared ground colour, then base terrain art
 * 3. Feature textures (fields, sand, swamp, ...) and roads
 * 4. Secondary terrain art (woods, buildings, rubble), then a trench over it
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

import { isometricFacingSides } from '../HexMapDisplay/HexMapDisplay.isometricMaterial';
import {
  formatSvgCoordinate,
  hexPath,
  hexToPixel,
} from '../HexMapDisplay/renderHelpers';
import { IsometricHeading } from '../HexMapDisplay/TabletopContext';
import {
  tabletopDirectionForEdge,
  tabletopHexVertex,
} from '../tabletop/TabletopTile.model';
import {
  reliefGroundFor,
  surfaceKindFor,
} from '../tabletop/TabletopTile.surface';
import { GroundTexture } from './GroundTexture';
import { hasRampart, RampartBank } from './RampartBank';
import {
  TerrainBaseLayer,
  TerrainContourLines,
  TerrainFeatureTextureLayer,
  TerrainPrintEdge,
  TerrainReliefWash,
  TerrainSecondaryLayer,
} from './TerrainArtLayer.layers';
import { resolveBoardTerrainStack } from './TerrainArtLayer.model';
import {
  featureTextureTypes,
  hasBridge,
  hasRoadSurface,
  reliefFor,
  roadLinkDirections,
} from './TerrainCartography.model';
import { TerrainRoadNetwork } from './TerrainRoadNetwork';
import { hasTrench, TrenchLine } from './TrenchLine';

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
}

/** The nearer tile covers the outer wall because both tops share a plane.
 * Keep a narrow bevel on the high side of the joint, under roads, scenery,
 * unit markers and orders. The open edge already has a visible wall. */
function IsometricSteps({
  hex,
  terrainLookup,
}: Pick<
  TerrainArtLayerProps,
  'hex' | 'terrainLookup'
>): React.ReactElement | null {
  const heading = React.useContext(IsometricHeading);
  if (heading === null) return null;
  const center = hexToPixel(hex);
  const point = (index: number, scale: number) => {
    const v = tabletopHexVertex(index);
    return `${formatSvgCoordinate(center.x + v.x * scale)},${formatSvgCoordinate(center.y + v.y * scale)}`;
  };
  return (
    <>
      {isometricFacingSides(hex, terrainLookup, heading).map(
        ({ face, fill, interiorDrop }) => {
          if (!interiorDrop) return null;
          const { edgeStartIndex: a, edgeEndIndex: b } = face;
          // At phone scale the first level must read as a face, not another
          // grid line. Leave the middle of the hex free on steeper banks.
          const upper = 1 - Math.min(0.28, 0.16 + interiorDrop * 0.06);
          return (
            <polygon
              key={face.id}
              data-isometric-step={face.id}
              points={[
                point(a, 1),
                point(b, 1),
                point(b, upper),
                point(a, upper),
              ].join(' ')}
              fill={fill}
              fillOpacity={0.93}
              pointerEvents="none"
              aria-hidden="true"
            />
          );
        },
      )}
    </>
  );
}

export const TerrainArtLayer = React.memo(function TerrainArtLayer({
  hex,
  terrain,
  terrainLookup,
}: TerrainArtLayerProps): React.ReactElement {
  const { x, y } = hexToPixel(hex);
  const elevation = terrain?.elevation ?? 0;
  const pathD = hexPath(x, y);
  const ground = surfaceKindFor(terrain?.features ?? []);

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
        fill={ground.fill}
        pathD={pathD}
      />
      <TerrainFeatureTextureLayer hex={hex} x={x} y={y} types={textureTypes} />
      <GroundTexture
        hex={hex}
        terrainLookup={terrainLookup}
        kind={ground.kind}
      />
      <IsometricSteps hex={hex} terrainLookup={terrainLookup} />
      {roadDirections && (
        <TerrainRoadNetwork
          hex={hex}
          x={x}
          y={y}
          directions={roadDirections}
          bridge={hasBridge(terrain?.features)}
        />
      )}
      <TerrainSecondaryLayer hex={hex} x={x} y={y} stack={stack} />
      {hasRampart(terrain?.features) && <RampartBank x={x} y={y} />}
      {/* Over the roofs, which from above would hide most of the line. */}
      {hasTrench(terrain?.features) && <TrenchLine x={x} y={y} />}
      <TerrainReliefWash
        hex={hex}
        pathD={pathD}
        relief={reliefFor(elevation, reliefGroundFor(ground.kind))}
      />
      <TerrainContourLines hex={hex} contours={contours} />
      <TerrainPrintEdge x={x} y={y} />
    </g>
  );
});
