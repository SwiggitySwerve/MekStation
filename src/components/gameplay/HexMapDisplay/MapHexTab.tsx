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

/** One icon, and a short text beside it, standing upright on a hex. */
export function MapHexTab({
  hex,
  icon,
  paint,
  rise,
  text,
  label,
  mapKey,
  testId,
}: {
  readonly hex: IHexCoordinate;
  readonly icon: AppIconName;
  readonly paint: { readonly fill: string; readonly edge: string };
  /** How far below the middle of the hex it stands, in hex sizes. */
  readonly rise: number;
  readonly text?: string;
  readonly label: string;
  readonly mapKey: string;
  readonly testId: string;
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
    <g role="img" aria-label={label} data-testid={testId} data-map-key={mapKey}>
      <OverlayUpright
        projection={projection}
        anchor={overlayHexCenter(projection, hex)}
      >
        {({ x, y }) => (
          <g
            transform={`translate(${x} ${y + HEX_SIZE * rise}) scale(${size})`}
          >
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
    </g>
  );
}
