/**
 * The land beyond the edge on the Tabletop: inert and hidden from assistive
 * tech, painted under every hex of the board, whose outer tiles draw the line
 * where play ends. Mounted by `BoardSurroundLayer`.
 */

import React from 'react';

import type { IHexCoordinate, IHexTerrain } from '@/types/gameplay';

import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IRect } from './HexMapDisplay.boardSurround';

import {
  distanceBeyond,
  landBeyond,
  landHaze,
  LAND_DIM,
} from './HexMapDisplay.boardSurroundLand';
import {
  type IBoardSurroundSceneryRequest,
  type ITabletopSurroundProjection,
  tabletopLandPaths,
  tabletopLandScenery,
} from './HexMapDisplay.boardSurroundTabletop';
import { hexToPixel } from './renderHelpers';

interface ITabletopSurroundProps {
  readonly hexes: readonly IHexCoordinate[];
  readonly terrainLookup: ReadonlyMap<string, IHexTerrain>;
  readonly cover: IRect;
  readonly projection: ITabletopSurroundProjection;
  readonly renderScenery?: (
    request: IBoardSurroundSceneryRequest,
  ) => React.ReactNode;
}

export const TabletopSurround = React.memo(function TabletopSurround({
  hexes,
  terrainLookup,
  cover,
  projection,
  renderScenery,
}: ITabletopSurroundProps): React.ReactElement {
  const land = landBeyond(hexes, terrainLookup);
  const paths = React.useMemo(
    () => tabletopLandPaths(land, projection),
    [land, projection],
  );
  const scenery = React.useMemo(
    () =>
      renderScenery &&
      tabletopLandScenery(land, projection).map((cell) => {
        const at = hexToPixel(cell);
        const { x, y } = projection.offset(cell);
        return (
          <g
            key={coordToKey(cell)}
            transform={`translate(${at.x + x} ${at.y + y})`}
            opacity={
              LAND_DIM * (1 - landHaze(distanceBeyond(land.supports, at)))
            }
          >
            {renderScenery({
              hex: cell.terrain.coordinate,
              terrain: cell.terrain,
              terrainLookup: land.terrain,
              projection,
              occupied: false,
              subdued: true,
            })}
          </g>
        );
      }),
    [land, projection, renderScenery],
  );

  return (
    <g
      data-testid="board-surround"
      data-surround-mode="tabletop"
      aria-hidden="true"
      pointerEvents="none"
    >
      <rect data-testid="board-surround-far" {...cover} fill={land.haze} />
      <g data-testid="board-surround-near" transform={projection.upright}>
        {paths.map(({ d, fill }, index) => (
          <path key={index} d={d} fill={fill} />
        ))}
      </g>
      <g data-testid="board-surround-scenery">{scenery}</g>
    </g>
  );
});
