import React from 'react';

import type { IGameState } from '@/types/gameplay';

import { iconGlyphs } from '@/components/ui/iconGlyphs';
import { HEX_SIZE } from '@/constants/hexMap';
import { MAP_MINE_PAINT } from '@/constants/mapOverlays';
import { keyToCoord } from '@/utils/gameplay/hexMath';

import {
  OverlayUpright,
  overlayHexCenter,
  useOverlayTabletopProjection,
} from './Overlays.tabletopAnchor';
import { useTabletopScale } from './TabletopContext';

/** The icon's size on the board, and its limits on the screen. */
const ICON = 24;
const MIN_ICON_PIXELS = 20;
const MAX_ICON_PIXELS = 36;
/** Zoomed out further than this, a hex has no room for the density. */
const DENSITY_MIN_SCALE = 0.55;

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
  const scale = useTabletopScale();
  const zoom = scale > 0 ? scale : 1;
  const pixels = Math.min(
    MAX_ICON_PIXELS,
    Math.max(MIN_ICON_PIXELS, ICON * zoom),
  );
  const size = pixels / (ICON * zoom);
  const known = Object.entries(minefields ?? {}).filter(
    ([, field]) => !field.hidden && !field.detonated,
  );
  if (known.length === 0) return null;
  return (
    <g data-testid="map-mines-layer" pointerEvents="none">
      {known.map(([key, { density }]) => {
        const hex = keyToCoord(key);
        const shown = scale >= DENSITY_MIN_SCALE ? density : undefined;
        const width = ICON + 6 + (shown ? 8 * `${shown}`.length + 4 : 0);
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
                <g
                  transform={`translate(${x} ${y + HEX_SIZE * 0.3}) scale(${size})`}
                >
                  <rect
                    x={-width / 2}
                    y={-ICON / 2 - 2}
                    width={width}
                    height={ICON + 4}
                    rx={6}
                    fill={MAP_MINE_PAINT.edge}
                    stroke={MAP_MINE_PAINT.fill}
                    strokeWidth={1.5}
                  />
                  <g
                    data-icon-name="mine"
                    transform={`translate(${3 - width / 2} ${-ICON / 2})`}
                    color={MAP_MINE_PAINT.fill}
                  >
                    {iconGlyphs.mine}
                  </g>
                  {shown && (
                    <text
                      x={width / 2 - 5}
                      y={5}
                      textAnchor="end"
                      fontSize={14}
                      fontWeight="bold"
                      fill={MAP_MINE_PAINT.fill}
                    >
                      {shown}
                    </text>
                  )}
                </g>
              )}
            </OverlayUpright>
          </g>
        );
      })}
    </g>
  );
}
