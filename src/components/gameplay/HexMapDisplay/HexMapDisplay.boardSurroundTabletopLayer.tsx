/**
 * Tabletop board surround: a softly lit, inert landscape that runs from the
 * elevated play field to the horizon. No traced border or glow (the tile
 * art draws the real perimeter on the actual tiles); a faint contact shadow
 * and gentle dimming are the only edge cues. Pit fills sit under lifted
 * board hexes so lowered terrain never opens a hole. Mounted by
 * `BoardSurroundLayer`, inside the same inert, aria-hidden group contract.
 */

import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IRect } from './HexMapDisplay.boardSurround';

import { boardSurroundHexPath } from './HexMapDisplay.boardSurround';
import {
  type IBoardSurroundSceneryRequest,
  type ITabletopApronCell,
  type ITabletopSurroundProjection,
  TABLETOP_PIT_FILLS,
  tabletopApronCells,
  tabletopBoardPits,
  tabletopFarTile,
  tabletopSurroundShade,
} from './HexMapDisplay.boardSurroundTabletop';

const SHADE_COLOR = '#151a14';
const CONTACT = { color: '#141812', width: 9, opacity: 0.16 } as const;

interface ITabletopSurroundProps {
  readonly uid: string;
  readonly hexes: readonly IHexCoordinate[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly cover: IRect;
  /** Traced outer sides of the flat board footprint. */
  readonly pathData: string;
  readonly projection: ITabletopSurroundProjection;
  readonly renderScenery?: (
    request: IBoardSurroundSceneryRequest,
  ) => React.ReactNode;
}

function offsetTransform(cell: ITabletopApronCell): string | undefined {
  const { x, y } = cell.offset;
  return x === 0 && y === 0 ? undefined : `translate(${x} ${y})`;
}

const TabletopFarDefs = React.memo(function TabletopFarDefs({
  tileId,
  shadeId,
  hexes,
  terrainLookup,
}: {
  readonly tileId: string;
  readonly shadeId: string;
  readonly hexes: readonly IHexCoordinate[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
}): React.ReactElement {
  const tile = React.useMemo(
    () => tabletopFarTile(hexes, terrainLookup),
    [hexes, terrainLookup],
  );
  const shade = React.useMemo(() => tabletopSurroundShade(hexes), [hexes]);
  return (
    <defs>
      <pattern
        id={tileId}
        patternUnits="userSpaceOnUse"
        x={0}
        y={0}
        width={tile.width}
        height={tile.height}
      >
        <rect width={tile.width} height={tile.height} fill={tile.backdrop} />
        {tile.cells.map((cell, index) => (
          <path
            key={index}
            d={boardSurroundHexPath(cell.x, cell.y)}
            fill={cell.fill}
          />
        ))}
      </pattern>
      <radialGradient
        id={shadeId}
        gradientUnits="userSpaceOnUse"
        cx={shade.cx}
        cy={shade.cy}
        r={shade.r}
      >
        {shade.stops.map(([offset, opacity]) => (
          <stop
            key={offset}
            offset={offset}
            stopColor={SHADE_COLOR}
            stopOpacity={opacity}
          />
        ))}
      </radialGradient>
    </defs>
  );
});

export const TabletopSurround = React.memo(function TabletopSurround({
  uid,
  hexes,
  terrainLookup,
  cover,
  pathData,
  projection,
  renderScenery,
}: ITabletopSurroundProps): React.ReactElement {
  const tileId = `board-surround-tabletop-tile-${uid}`;
  const shadeId = `board-surround-tabletop-shade-${uid}`;
  const cells = React.useMemo(
    () => tabletopApronCells(hexes, terrainLookup, projection),
    [hexes, terrainLookup, projection],
  );
  const pits = React.useMemo(
    () => tabletopBoardPits(hexes, projection),
    [hexes, projection],
  );
  const scenery = React.useMemo(() => {
    const placed = cells.filter((cell) => cell.scenery !== null);
    const lookup = new Map<string, IHexTerrain>(
      placed.map((cell) => [
        coordToKey(cell),
        {
          coordinate: { q: cell.q, r: cell.r },
          elevation: 0,
          features: [...(cell.scenery?.features ?? [])],
        },
      ]),
    );
    return placed.map((cell) => ({ cell, lookup }));
  }, [cells]);

  return (
    <g
      data-testid="board-surround"
      data-surround-mode="tabletop"
      aria-hidden="true"
      pointerEvents="none"
    >
      <TabletopFarDefs
        tileId={tileId}
        shadeId={shadeId}
        hexes={hexes}
        terrainLookup={terrainLookup}
      />
      <rect
        data-testid="board-surround-far"
        {...cover}
        fill={`url(#${tileId})`}
      />
      <g data-testid="board-surround-near">
        {cells.map((cell) => (
          <path
            key={`${cell.q},${cell.r}`}
            d={boardSurroundHexPath(cell.x, cell.y)}
            transform={offsetTransform(cell)}
            fill={cell.fill}
          />
        ))}
      </g>
      <rect {...cover} fill="url(#ground-wash)" />
      <rect
        data-testid="board-surround-shade"
        {...cover}
        fill={`url(#${shadeId})`}
      />
      <path
        data-testid="board-surround-contact"
        d={pathData}
        fill="none"
        stroke={CONTACT.color}
        strokeWidth={CONTACT.width}
        strokeOpacity={CONTACT.opacity}
        strokeLinejoin="round"
      />
      <g data-testid="board-surround-pits">
        {pits.raised && (
          <path
            data-pit="raised"
            d={pits.raised}
            fill={TABLETOP_PIT_FILLS.raised}
          />
        )}
        {pits.lowered && (
          <path
            data-pit="lowered"
            d={pits.lowered}
            fill={TABLETOP_PIT_FILLS.lowered}
          />
        )}
      </g>
      {renderScenery && scenery.length > 0 && (
        <g data-testid="board-surround-scenery">
          {scenery.map(({ cell, lookup }) => {
            const key = coordToKey(cell);
            const terrain = lookup.get(key);
            if (!terrain) return null;
            return (
              <g key={key} transform={`translate(${cell.x} ${cell.y})`}>
                {renderScenery({
                  hex: terrain.coordinate,
                  terrain,
                  terrainLookup: lookup,
                  projection,
                  occupied: false,
                  subdued: true,
                })}
              </g>
            );
          })}
        </g>
      )}
    </g>
  );
});
