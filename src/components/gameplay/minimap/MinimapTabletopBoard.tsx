import React from 'react';

import type { IWorldBounds } from './minimapGeometry';
import type { ITabletopMinimapBoard } from './minimapTabletop';

import { MINIMAP_COLORS } from './MinimapDots';

/**
 * The tabletop board as the main camera sees it: ground footprints in the
 * edge colour (they show as walls under raised ground), then every top face
 * far to near, then the off-level cells as their own outlined faces so
 * hills and hollows read on the locator.
 */
export function MinimapTabletopBoard({
  board,
  hexCount,
  frame,
}: {
  readonly board: ITabletopMinimapBoard;
  readonly hexCount: number;
  readonly frame: { readonly width: number; readonly height: number };
}): React.ReactElement {
  const bounds: IWorldBounds = board.bounds;
  const scale = frame.width / bounds.width;
  const transform = `scale(${scale}) translate(${-bounds.minX} ${-bounds.minY})`;
  return (
    <g transform={transform} data-testid="minimap-backdrop">
      <path
        d={board.ground}
        fill={MINIMAP_COLORS.boardEdge}
        stroke={MINIMAP_COLORS.boardEdge}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
      />
      <path
        d={board.tops}
        fill={MINIMAP_COLORS.board}
        stroke={MINIMAP_COLORS.board}
        strokeWidth={0.75}
        vectorEffect="non-scaling-stroke"
        strokeLinejoin="round"
        data-testid="minimap-board"
        data-projection="tabletop"
        data-hex-count={hexCount}
        data-world-width={bounds.width}
      />
      {board.raised.map((face) => (
        <path
          key={face.key}
          d={face.top}
          fill={MINIMAP_COLORS.board}
          stroke={MINIMAP_COLORS.boardEdge}
          strokeWidth={0.75}
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          data-testid={`minimap-top-${face.key}`}
          data-cx={face.centre.x}
          data-cy={face.centre.y}
        />
      ))}
    </g>
  );
}
