import React from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';
import type { IHexCoordinate } from '@/types/gameplay';

import { iconGlyphs } from '@/components/ui/iconGlyphs';
import { HEX_SIZE } from '@/constants/hexMap';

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
/** Zoomed out further than this, a hex has no room for the text. */
const TEXT_MIN_SCALE = 0.55;

/** An icon on a small plate in a hex, with a word or number beside it. */
export function MapMarkPlate({
  hex,
  icon,
  text,
  paint,
}: {
  readonly hex: IHexCoordinate;
  readonly icon: AppIconName;
  readonly text?: string;
  readonly paint: { readonly fill: string; readonly edge: string };
}): React.ReactElement {
  const projection = useOverlayTabletopProjection();
  const scale = useTabletopScale();
  const zoom = scale > 0 ? scale : 1;
  const pixels = Math.min(
    MAX_ICON_PIXELS,
    Math.max(MIN_ICON_PIXELS, ICON * zoom),
  );
  const size = pixels / (ICON * zoom);
  const shown = scale >= TEXT_MIN_SCALE ? text : undefined;
  const width = ICON + 6 + (shown ? 8 * shown.length + 4 : 0);
  return (
    <OverlayUpright
      projection={projection}
      anchor={overlayHexCenter(projection, hex)}
    >
      {({ x, y }) => (
        <g transform={`translate(${x} ${y + HEX_SIZE * 0.3}) scale(${size})`}>
          <rect
            x={-width / 2}
            y={-ICON / 2 - 2}
            width={width}
            height={ICON + 4}
            rx={6}
            fill={paint.edge}
            stroke={paint.fill}
            strokeWidth={1.5}
          />
          <g
            data-icon-name={icon}
            transform={`translate(${3 - width / 2} ${-ICON / 2})`}
            color={paint.fill}
            // As `SvgIcon` draws them: line icons stay lines.
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            {iconGlyphs[icon]}
          </g>
          {shown && (
            <text
              x={width / 2 - 5}
              y={5}
              textAnchor="end"
              fontSize={14}
              fontWeight="bold"
              fill={paint.fill}
            >
              {shown}
            </text>
          )}
        </g>
      )}
    </OverlayUpright>
  );
}
