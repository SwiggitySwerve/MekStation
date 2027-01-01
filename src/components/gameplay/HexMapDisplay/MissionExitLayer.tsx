import React from 'react';

/** The board edge a breakthrough or a convoy has to leave over. */
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import { HEX_SIZE } from '@/constants/hexMap';
import { MAP_EXIT_PAINT } from '@/constants/mapOverlays';
import { missionExitHexes } from '@/utils/gameplay/objectives/battleMission';

import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';
import { hexPath } from './renderHelpers';

export function MissionExitLayer({
  edge,
  size,
}: {
  readonly edge: 'north' | 'south';
  readonly size: IBoardSize;
}): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const hexes = missionExitHexes(edge, size);
  const middle = hexes[Math.floor(hexes.length / 2)];
  return (
    <g
      data-testid="mission-exit-layer"
      data-exit-edge={edge}
      role="img"
      aria-label={`Exit Edge: ${edge}`}
      pointerEvents="none"
    >
      {hexes.map((hex) => {
        const { x, y } = overlayHexCenter(projection, hex);
        return (
          <path
            key={`${hex.q},${hex.r}`}
            data-testid={`mission-exit-hex-${hex.q},${hex.r}`}
            data-map-key="exit-edge"
            d={hexPath(x, y, HEX_SIZE * 0.92)}
            fill={MAP_EXIT_PAINT.fill}
            fillOpacity={0.18}
            stroke={MAP_EXIT_PAINT.edge}
            strokeWidth={2}
          />
        );
      })}
      {middle && (
        <OverlayUpright
          projection={projection}
          anchor={overlayHexCenter(projection, middle)}
        >
          {({ x, y }) => (
            <text
              x={x}
              y={y}
              textAnchor="middle"
              dominantBaseline="middle"
              fontSize={HEX_SIZE * 0.3}
              fontWeight="bold"
              fill={MAP_EXIT_PAINT.edge}
              stroke="#ffffff"
              strokeWidth={3}
              paintOrder="stroke"
            >
              Exit Edge
            </text>
          )}
        </OverlayUpright>
      )}
    </g>
  );
}
