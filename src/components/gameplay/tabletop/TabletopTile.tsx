/**
 * Tabletop Tile
 *
 * One raised hex of the tabletop board, drawn around its local origin
 * (HexCell translates it to the hex's axial centre inside the cell's
 * lifted root, so the parent affine applies exactly once). Layers, back
 * to front: exposed side walls (screen-aligned, the only art that takes
 * pointer events, so a wall click selects the upper tile that owns it),
 * the textured top with soft directional lips, water shore, connected
 * roads, the gold-and-dark rim at the real board edge, then scenery.
 * The top's hit path stays HexCell's native polygon.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */

import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import type { ITabletopProjection } from '../HexMapDisplay/tabletopProjection';

import { hexPath, hexToPixel } from '../HexMapDisplay/renderHelpers';
import { projectTabletopVertex } from '../HexMapDisplay/tabletopProjection';
import { roadLinkDirections } from '../terrain/TerrainCartography.model';
import { TerrainRoadNetwork } from '../terrain/TerrainRoadNetwork';
import { shadeTabletopColor } from './tabletopColor';
import { TabletopScenery } from './TabletopScenery';
import {
  TABLETOP_TILE_CLIP_ID,
  tabletopTexturePatternId,
} from './TabletopTile.defs';
import {
  TABLETOP_PLINTH_DEPTH,
  buildTabletopWalls,
  tabletopBoardFloorLift,
  tabletopReliefEdges,
  tabletopCastShadow,
  tabletopEdgesPath,
  tabletopLitEdges,
  tabletopPolygonPath,
  tabletopRimEdges,
  tabletopShoreEdges,
  tabletopWallDetailPath,
  type ITabletopWall,
  type TabletopProjectPoint,
} from './TabletopTile.model';
import { tabletopSurfaceFor } from './TabletopTile.surface';

export { TabletopTileDefs } from './TabletopTile.defs';

export interface ITabletopTileProps {
  readonly hex: IHexCoordinate;
  readonly terrain?: IHexTerrain;
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly projection: ITabletopProjection;
  readonly occupied: boolean;
}

const HEX_D = hexPath(0, 0);
const CLIP = `url(#${TABLETOP_TILE_CLIP_ID})`;

/** Earth strata, lit from the screen's upper left: right, front, left. */
const EARTH_FACE = '#826848';
const RIM_FACE = '#2b302d';
const FACE_LIGHT: readonly [number, number, number] = [0.69, 0.94, 1.14];
const JOINT_INK = '#3b3328';
const RIM_GOLD = '#b89a5c';
const RIM_DARK = '#1d221f';
const TOP_JOINT = '#46503f';
const LIT_LIP = '#fbf5dc';
const SHADE_LIP = '#26301f';
const SHORE = '#dfece6';

const floorCache = new WeakMap<
  ITabletopProjection,
  WeakMap<ReadonlyMap<string, IHexTerrain>, number>
>();

/** Shared plinth floor for a board, computed once per projection + lookup. */
function boardFloorLift(
  projection: ITabletopProjection,
  terrainLookup: ReadonlyMap<string, IHexTerrain>,
  contains: ITabletopProjection['contains'],
): number {
  let byLookup = floorCache.get(projection);
  if (!byLookup) {
    byLookup = new WeakMap();
    floorCache.set(projection, byLookup);
  }
  const cached = byLookup.get(terrainLookup);
  if (cached !== undefined) return cached;
  const floor = tabletopBoardFloorLift(
    terrainLookup,
    projection.lift,
    contains,
  );
  byLookup.set(terrainLookup, floor);
  return floor;
}

function wallFill(wall: ITabletopWall): string {
  return shadeTabletopColor(
    wall.kind === 'rim' ? RIM_FACE : EARTH_FACE,
    FACE_LIGHT[wall.facing],
  );
}

/** Thin turf lip along each wall's top edge, a step's crisp shoulder. */
function lipPath(walls: readonly ITabletopWall[]): string {
  return walls
    .map(({ points: [a, b] }) =>
      tabletopPolygonPath([
        a,
        b,
        { x: b.x, y: b.y + 1.6 },
        { x: a.x, y: a.y + 1.6 },
      ]),
    )
    .join('');
}

/** Soft contact shade where each wall meets the ground below. */
function footPath(walls: readonly ITabletopWall[]): string {
  return walls
    .map(({ points: [, , c, d] }) => {
      const h = 2.4;
      return tabletopPolygonPath([
        { x: d.x, y: d.y - h },
        { x: c.x, y: c.y - h },
        c,
        d,
      ]);
    })
    .join('');
}

/** Side transitions at the ends of rim walls. */
function rimEndPath(walls: readonly ITabletopWall[]): string {
  return walls
    .filter((wall) => wall.kind === 'rim')
    .map(
      ({ points: [a, b], drop }) =>
        `M${a.x.toFixed(2)},${a.y.toFixed(2)}v${drop.toFixed(2)}M${b.x.toFixed(2)},${b.y.toFixed(2)}v${drop.toFixed(2)}`,
    )
    .join('');
}

function TabletopTileWalls({
  hex,
  walls,
  levelHeight,
}: {
  readonly hex: IHexCoordinate;
  readonly walls: readonly ITabletopWall[];
  readonly levelHeight: number;
}): React.ReactElement | null {
  if (walls.length === 0) return null;
  const details = walls
    .map((wall) => tabletopWallDetailPath(wall, levelHeight, hex))
    .join('');
  const rimEnds = rimEndPath(walls);
  return (
    <>
      <g pointerEvents="visiblePainted" data-testid="tabletop-tile-walls">
        {walls.map((wall) => (
          <path
            key={wall.edge}
            d={tabletopPolygonPath(wall.points)}
            fill={wallFill(wall)}
            stroke={wall.kind === 'rim' ? RIM_DARK : JOINT_INK}
            strokeWidth={0.6}
            strokeLinejoin="round"
            data-wall-edge={wall.edge}
            data-wall-kind={wall.kind}
            data-wall-drop={wall.drop.toFixed(2)}
          />
        ))}
      </g>
      <path
        d={details}
        fill="none"
        stroke={JOINT_INK}
        strokeWidth={0.72}
        strokeOpacity={0.54}
      />
      <path d={footPath(walls)} fill="#141a16" fillOpacity={0.32} />
      {rimEnds && (
        <path
          d={rimEnds}
          fill="none"
          stroke={RIM_GOLD}
          strokeWidth={0.7}
          opacity={0.55}
        />
      )}
    </>
  );
}

function TabletopTileRoad({
  hex,
  terrainLookup,
  bridge,
}: {
  readonly hex: IHexCoordinate;
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly bridge: boolean;
}): React.ReactElement {
  const { x, y } = hexToPixel(hex);
  return (
    <g clipPath={CLIP}>
      <g transform={`translate(${-x} ${-y})`}>
        <TerrainRoadNetwork
          hex={hex}
          x={x}
          y={y}
          directions={roadLinkDirections(hex, terrainLookup)}
          bridge={bridge}
        />
      </g>
    </g>
  );
}

export const TabletopTile = React.memo(function TabletopTile({
  hex,
  terrain,
  terrainLookup,
  projection,
  occupied,
}: ITabletopTileProps): React.ReactElement {
  const { rotationStep, levelHeight, upright, lift } = projection;
  const { contains } = projection;
  const project: TabletopProjectPoint = (x, y) =>
    projectTabletopVertex(x, y, 0, rotationStep);
  const surface = tabletopSurfaceFor(hex, terrain);
  const floor = boardFloorLift(projection, terrainLookup, contains);
  const walls = buildTabletopWalls({
    hex,
    rotationStep,
    project,
    liftOf: lift,
    contains,
    rimDrop: lift(hex) - floor + TABLETOP_PLINTH_DEPTH,
  });
  const rimEdges = tabletopRimEdges(hex, contains);
  const { lit, shaded } = tabletopLitEdges(rotationStep);
  const { crest, contact } = tabletopReliefEdges(
    hex,
    rotationStep,
    lift,
    contains,
  );
  const cast = tabletopCastShadow(hex, contact, rotationStep, lift);
  const shore = surface.water ? tabletopShoreEdges(hex, terrainLookup) : [];

  return (
    <g
      pointerEvents="none"
      data-testid={`tabletop-tile-${hex.q}-${hex.r}`}
      data-tabletop-surface={surface.kind}
      data-tabletop-walls={walls.map((wall) => wall.edge).join(',')}
      data-tabletop-rim={rimEdges.join(',')}
      data-tabletop-occupied={occupied ? 'true' : undefined}
    >
      <g transform={upright}>
        <TabletopTileWalls hex={hex} walls={walls} levelHeight={levelHeight} />
        {walls.length > 0 && (
          <path
            d={lipPath(walls)}
            fill={shadeTabletopColor(surface.fill, 0.74)}
          />
        )}
      </g>
      <path d={HEX_D} fill={surface.fill} />
      <path
        d={HEX_D}
        fill={`url(#${tabletopTexturePatternId(surface.texture, surface.variant)})`}
      />
      <g clipPath={CLIP} fill="none" strokeLinecap="round">
        {surface.kind === 'deepWater' && (
          <path
            d={HEX_D}
            transform="scale(0.68)"
            fill="#20343c"
            opacity={0.22}
          />
        )}
        {cast && (
          <path
            data-testid="tabletop-cast-shadow"
            pointerEvents="none"
            d={cast}
            fill="#1c2631"
            fillOpacity={0.21}
          />
        )}
        {contact.length > 0 && (
          <path
            d={tabletopEdgesPath(contact)}
            stroke="#141a16"
            strokeWidth={7}
            strokeOpacity={0.24}
          />
        )}
        {shore.length > 0 && (
          <path
            d={tabletopEdgesPath(shore)}
            stroke={SHORE}
            strokeWidth={3}
            opacity={0.42}
          />
        )}
        <path
          d={tabletopEdgesPath(lit)}
          stroke={LIT_LIP}
          strokeWidth={2.4}
          opacity={0.2}
        />
        <path
          d={tabletopEdgesPath(shaded)}
          stroke={SHADE_LIP}
          strokeWidth={2.4}
          strokeOpacity={0.14}
        />
        {crest.length > 0 && (
          <path
            data-testid="tabletop-step-crest"
            d={tabletopEdgesPath(crest)}
            stroke={LIT_LIP}
            strokeWidth={3.8}
            strokeOpacity={0.65}
          />
        )}
      </g>
      {surface.road && (
        <TabletopTileRoad
          hex={hex}
          terrainLookup={terrainLookup}
          bridge={surface.bridge}
        />
      )}
      <path
        d={HEX_D}
        fill="none"
        stroke={TOP_JOINT}
        strokeWidth={0.8}
        strokeOpacity={0.5}
        strokeLinejoin="round"
      />
      {occupied && (
        <g
          data-testid="tabletop-occupied-rim"
          pointerEvents="none"
          transform="scale(0.94)"
          strokeLinejoin="round"
        >
          <path
            d={HEX_D}
            fill={LIT_LIP}
            fillOpacity={0.1}
            stroke={RIM_DARK}
            strokeOpacity={0.7}
            strokeWidth={3}
          />
          <path
            d={HEX_D}
            fill="none"
            stroke={LIT_LIP}
            strokeOpacity={0.92}
            strokeWidth={1.45}
          />
        </g>
      )}
      {rimEdges.length > 0 && (
        <g
          transform={upright}
          fill="none"
          strokeLinecap="round"
          data-testid="tabletop-tile-rim"
        >
          <path
            d={tabletopEdgesPath(rimEdges, project)}
            stroke={RIM_DARK}
            strokeWidth={2.6}
          />
          <path
            d={tabletopEdgesPath(rimEdges, project)}
            stroke={RIM_GOLD}
            strokeWidth={1.1}
          />
        </g>
      )}
      <TabletopScenery
        hex={hex}
        terrain={terrain}
        terrainLookup={terrainLookup}
        projection={projection}
        occupied={occupied}
      />
    </g>
  );
});
