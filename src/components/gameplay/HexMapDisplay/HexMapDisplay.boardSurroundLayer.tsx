/**
 * Board surround layer: continuous terrain to the horizon plus a traced
 * rim around the playable board. Purely decorative; it sits first in the
 * projection layer (so every board hex paints over it and it follows pan,
 * zoom, rotation and shear), is hidden from assistive tech, and takes no
 * pointer events, so picks fall through to the board svg as before.
 */

import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import type {
  IBoardSurroundSceneryRequest,
  ITabletopSurroundProjection,
} from './HexMapDisplay.boardSurroundTabletop';

import {
  symbolIdForHex,
  variantCountFor,
} from '../terrain/TerrainCartography.model';
import {
  boardBoundaryLoops,
  boardSurroundCells,
  boardSurroundCoverRect,
  boardSurroundHexPath,
  boardSurroundShade,
  boardSurroundTile,
  boundaryBounds,
  boundaryPathData,
  type IBoardSurroundArt,
  type IRect,
} from './HexMapDisplay.boardSurround';
import { TabletopSurround } from './HexMapDisplay.boardSurroundTabletopLayer';

const ART_SIZE = 80;
const ART_HALF = ART_SIZE / 2;

/** Darkest tone of the surround; also the container backdrop. */
export const BOARD_SURROUND_BACKDROP = '#111613';

const BORDER = {
  shadow: { color: '#000000', width: 72, opacity: 0.6, blur: 12 },
  detail: { color: '#8c6a33', width: 23, dash: '22 6 3 6' },
  rim: { color: '#16191b', width: 17 },
  edge: { color: '#d8b56a', width: 4.5 },
} as const;

/** Only mirror art without alternate layouts. Mirroring a tree would
 * reverse the turn that keeps its trunk upright in the camera. */
function variantTransform(art: IBoardSurroundArt): string | undefined {
  if (
    (art.base && variantCountFor(art.base) > 1) ||
    (art.secondary && variantCountFor(art.secondary) > 1)
  )
    return undefined;
  return art.variant % 2 === 1
    ? `translate(${2 * art.x} 0) scale(-1 1)`
    : undefined;
}

function SurroundArt({
  art,
}: {
  readonly art: IBoardSurroundArt;
}): React.ReactElement {
  const x = art.x - ART_HALF;
  const y = art.y - ART_HALF;
  return (
    <g
      transform={variantTransform(art)}
      opacity={art.variant >= 2 ? 0.9 : undefined}
    >
      <path d={boardSurroundHexPath(art.x, art.y)} fill={art.fill} />
      {art.base && (
        <use
          href={`#${symbolIdForHex(art.base, art)}`}
          x={x}
          y={y}
          width={ART_SIZE}
          height={ART_SIZE}
        />
      )}
      {art.secondary && (
        <use
          href={`#${symbolIdForHex(art.secondary, art)}`}
          x={x}
          y={y}
          width={ART_SIZE}
          height={ART_SIZE}
        />
      )}
    </g>
  );
}

interface ISurroundStaticProps {
  readonly ids: ISurroundIds;
  readonly hexes: readonly IHexCoordinate[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
}

interface ISurroundIds {
  readonly tile: string;
  readonly shade: string;
  readonly outside: string;
  readonly blur: string;
}

/** Pattern, shade gradient, clip and blur: rebuilt only with the board. */
const SurroundDefs = React.memo(function SurroundDefs({
  ids,
  hexes,
  terrainLookup,
  outsidePath,
  bounds,
}: ISurroundStaticProps & {
  readonly outsidePath: string;
  readonly bounds: IRect;
}): React.ReactElement {
  const tile = React.useMemo(
    () => boardSurroundTile(hexes, terrainLookup),
    [hexes, terrainLookup],
  );
  const shade = React.useMemo(() => boardSurroundShade(hexes), [hexes]);
  return (
    <defs>
      <pattern
        id={ids.tile}
        patternUnits="userSpaceOnUse"
        x={0}
        y={0}
        width={tile.width}
        height={tile.height}
      >
        {tile.cells.map((art, index) => (
          <SurroundArt key={index} art={art} />
        ))}
      </pattern>
      <radialGradient
        id={ids.shade}
        gradientUnits="userSpaceOnUse"
        cx={shade.cx}
        cy={shade.cy}
        r={shade.r}
      >
        {shade.stops.map(([offset, opacity]) => (
          <stop
            key={offset}
            offset={offset}
            stopColor={BOARD_SURROUND_BACKDROP}
            stopOpacity={opacity}
          />
        ))}
      </radialGradient>
      <clipPath id={ids.outside}>
        <path d={outsidePath} clipRule="evenodd" />
      </clipPath>
      <filter
        id={ids.blur}
        filterUnits="userSpaceOnUse"
        x={bounds.x}
        y={bounds.y}
        width={bounds.width}
        height={bounds.height}
      >
        <feGaussianBlur stdDeviation={BORDER.shadow.blur} />
      </filter>
    </defs>
  );
});

const NearCells = React.memo(function NearCells({
  hexes,
  terrainLookup,
}: Omit<ISurroundStaticProps, 'ids'>): React.ReactElement {
  const cells = React.useMemo(
    () => boardSurroundCells(hexes, terrainLookup),
    [hexes, terrainLookup],
  );
  return (
    <g data-testid="board-surround-near">
      {cells.map((cell) => (
        <SurroundArt key={`${cell.q},${cell.r}`} art={cell} />
      ))}
    </g>
  );
});

const BoardBorder = React.memo(function BoardBorder({
  ids,
  pathData,
}: {
  readonly ids: ISurroundIds;
  readonly pathData: string;
}): React.ReactElement {
  const clip = `url(#${ids.outside})`;
  const stroke = {
    d: pathData,
    fill: 'none',
    strokeLinejoin: 'round' as const,
    clipPath: clip,
  };
  return (
    <g data-testid="board-surround-border">
      <path
        {...stroke}
        data-border-part="shadow"
        stroke={BORDER.shadow.color}
        strokeWidth={BORDER.shadow.width}
        strokeOpacity={BORDER.shadow.opacity}
        filter={`url(#${ids.blur})`}
      />
      <path
        {...stroke}
        data-border-part="detail"
        stroke={BORDER.detail.color}
        strokeWidth={BORDER.detail.width}
        strokeDasharray={BORDER.detail.dash}
        strokeLinejoin="miter"
      />
      <path
        {...stroke}
        data-border-part="rim"
        stroke={BORDER.rim.color}
        strokeWidth={BORDER.rim.width}
      />
      <path
        {...stroke}
        data-border-part="edge"
        stroke={BORDER.edge.color}
        strokeWidth={BORDER.edge.width}
      />
    </g>
  );
});

export interface BoardSurroundLayerProps {
  /** Every playable hex (the full board, not a culled render list). */
  readonly hexes: readonly IHexCoordinate[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  /** The board svg's rendered (overscanned) viewBox, in projected space. */
  readonly viewBox: string;
  /**
   * The tabletop projection when the camera is in tabletop mode. Replaces
   * the traced border and glow with a quiet landscape and pit fills.
   */
  readonly tabletop?: ITabletopSurroundProjection | null;
  /** Draws standing scenery (e.g. `TabletopScenery`) on a safe apron cell. */
  readonly renderScenery?: (
    request: IBoardSurroundSceneryRequest,
  ) => React.ReactNode;
}

export const BoardSurroundLayer = React.memo(function BoardSurroundLayer({
  hexes,
  terrainLookup,
  viewBox,
  tabletop = null,
  renderScenery,
}: BoardSurroundLayerProps): React.ReactElement {
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const ids = React.useMemo<ISurroundIds>(
    () => ({
      tile: `board-surround-tile-${uid}`,
      shade: `board-surround-shade-${uid}`,
      outside: `board-surround-outside-${uid}`,
      blur: `board-surround-blur-${uid}`,
    }),
    [uid],
  );
  const loops = React.useMemo(() => boardBoundaryLoops(hexes), [hexes]);
  const pathData = React.useMemo(() => boundaryPathData(loops), [loops]);
  const bounds = React.useMemo(
    () => boundaryBounds(loops, BORDER.shadow.width * 2),
    [loops],
  );
  const outsidePath = React.useMemo(
    () =>
      `M${bounds.x},${bounds.y}h${bounds.width}v${bounds.height}h${-bounds.width}Z ${pathData}`,
    [bounds, pathData],
  );
  const cover = React.useMemo(() => boardSurroundCoverRect(viewBox), [viewBox]);

  if (tabletop) {
    return (
      <TabletopSurround
        uid={uid}
        hexes={hexes}
        terrainLookup={terrainLookup}
        cover={cover}
        pathData={pathData}
        projection={tabletop}
        renderScenery={renderScenery}
      />
    );
  }

  return (
    <g data-testid="board-surround" aria-hidden="true" pointerEvents="none">
      <SurroundDefs
        ids={ids}
        hexes={hexes}
        terrainLookup={terrainLookup}
        outsidePath={outsidePath}
        bounds={bounds}
      />
      <rect
        data-testid="board-surround-far"
        {...cover}
        fill={`url(#${ids.tile})`}
      />
      <NearCells hexes={hexes} terrainLookup={terrainLookup} />
      <rect {...cover} fill="url(#ground-wash)" />
      <rect
        data-testid="board-surround-shade"
        {...cover}
        fill={`url(#${ids.shade})`}
      />
      <BoardBorder ids={ids} pathData={pathData} />
    </g>
  );
});
