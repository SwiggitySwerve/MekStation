import React from 'react';

import type { IGameState } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { MAP_MINE_PAINT } from '@/constants/mapOverlays';
import { keyToCoord } from '@/utils/gameplay/hexMath';

import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';

/**
 * The minefields everyone knows of: those that went off and can again. A
 * hidden field is never drawn, whoever looks, and a spent one is harmless.
 */
export function MapMinesLayer({
  minefields,
}: {
  readonly minefields: IGameState['minefields'];
}): React.ReactElement | null {
  const projection = useOverlayTabletopProjection();
  const known = Object.entries(minefields ?? {}).filter(
    ([, field]) => !field.hidden && !field.detonated,
  );
  if (known.length === 0) return null;
  return (
    <g data-testid="map-mines-layer" pointerEvents="none">
      {known.map(([key, { density }]) => {
        const hex = keyToCoord(key);
        return (
          <g
            key={key}
            role="img"
            aria-label={`Minefield at hex ${hex.q}, ${hex.r}${density ? `, density ${density}` : ''}`}
            data-testid={`map-mine-${key}`}
            data-map-key="mines"
          >
            <OverlayUpright
              projection={projection}
              anchor={overlayHexCenter(projection, hex)}
            >
              {({ x, y }) => (
                <g transform={`translate(${x} ${y + HEX_SIZE * 0.45})`}>
                  <path
                    d="M0 -12 L13 10 L-13 10 Z"
                    fill={MAP_MINE_PAINT.fill}
                    stroke={MAP_MINE_PAINT.edge}
                    strokeWidth={2}
                    strokeLinejoin="round"
                  />
                  <text
                    y={7}
                    textAnchor="middle"
                    fontSize={11}
                    fontWeight="bold"
                    fill={MAP_MINE_PAINT.edge}
                  >
                    {density ?? '!'}
                  </text>
                </g>
              )}
            </OverlayUpright>
          </g>
        );
      })}
    </g>
  );
}
