/**
 * The direction well of a tabletop tag: a dark disc holding one bright,
 * outlined, filled shaft-and-point arrow that points along the unit's projected primary
 * heading (screen degrees clockwise from up). Exposed on its own so an
 * animation path can tween `headingDegrees` without re-running tag layout.
 *
 * Wrecks have no live heading: `headingDegrees` is ignored and a cross is
 * drawn instead, so a destroyed unit never shows a false active facing.
 *
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

import { GameSide } from '@/types/gameplay';

export interface ITabletopHeadingTagProps {
  /** Well diameter in CSS px; the arrow spans at least 10×10 at 14. */
  readonly size: number;
  /** Projected heading, clockwise from screen up. */
  readonly headingDegrees: number;
  readonly side: GameSide;
  readonly destroyed: boolean;
}

export const TABLETOP_ARROW_FILL = '#fffbe8';
export const TABLETOP_WELL_FILL = '#05090c';

export function tabletopSideColor(side: GameSide): string {
  return side === GameSide.Player
    ? 'var(--tactical-allied, #6fd6ea)'
    : 'var(--tactical-opposing, #ff8f7d)';
}

/**
 * Arrow polygon for a well of `size`, pointing up, centred on 0,0: a broad
 * triangular point over an explicit shaft, so the heading reads at a glance
 * and never looks like a symmetric chevron. At the 14px well floor it spans
 * 10.1 × 10.4 CSS px and stays inside the well ring.
 */
export function headingArrowPoints(size: number): string {
  const tip = -0.38 * size;
  const barb = -0.02 * size;
  const head = 0.36 * size;
  const shaft = 0.12 * size;
  const tail = 0.36 * size;
  return [
    [0, tip],
    [head, barb],
    [shaft, barb],
    [shaft, tail],
    [-shaft, tail],
    [-shaft, barb],
    [-head, barb],
  ]
    .map(
      ([x, y]) => `${Math.round(x * 100) / 100},${Math.round(y * 100) / 100}`,
    )
    .join(' ');
}

export function TabletopHeadingTag({
  size,
  headingDegrees,
  side,
  destroyed,
}: ITabletopHeadingTagProps): React.ReactElement {
  const radius = size / 2;
  const cross = size * 0.26;
  return (
    <g data-testid="tabletop-heading-tag" pointerEvents="none">
      <circle
        r={radius - 0.75}
        fill={TABLETOP_WELL_FILL}
        stroke={tabletopSideColor(side)}
        strokeWidth={1.5}
      />
      {destroyed ? (
        <path
          data-testid="tabletop-heading-wreck"
          d={`M${-cross},${-cross}L${cross},${cross}M${cross},${-cross}L${-cross},${cross}`}
          stroke="var(--tactical-text-muted, #8fa4b1)"
          strokeWidth={2}
          strokeLinecap="round"
        />
      ) : (
        <polygon
          data-testid="tabletop-heading-arrow"
          data-heading={Math.round(headingDegrees * 10) / 10}
          points={headingArrowPoints(size)}
          transform={`rotate(${headingDegrees})`}
          fill={TABLETOP_ARROW_FILL}
          stroke={TABLETOP_WELL_FILL}
          strokeWidth={1}
          strokeLinejoin="miter"
        />
      )}
    </g>
  );
}
