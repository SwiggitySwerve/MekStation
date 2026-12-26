import React from 'react';

import { GameSide } from '@/types/gameplay';

import { freeForAllName, isExtraSide } from '../sideLook';
import {
  LABEL_TARGET_MARKER,
  type ILabelPlateMetrics,
  type ILabelPlacement,
  type ILabelPoint,
} from './labelLayout';
import { tabletopSideColor } from './TabletopLabels.headingTag';

export const PLATE_FILL = 'rgba(7, 12, 16, 0.9)';
export const TARGET_FILL = '#ffd23f';
const TARGET_INK = '#05090c';
/** Marker geometry has one owner: the layout reserves the same footprint. */
const TARGET_GAP = LABEL_TARGET_MARKER.gap;
const TARGET_ARM = LABEL_TARGET_MARKER.arm;
const TARGET_CAPTION_PX = LABEL_TARGET_MARKER.captionPx;
const TARGET_CAPTION_HEIGHT = LABEL_TARGET_MARKER.captionHeight;
const TARGET_CAPTION_WIDTH = LABEL_TARGET_MARKER.captionWidth;

export function LabelLeader({
  leader: { from, bends, to },
  anchor,
  side,
}: {
  readonly leader: NonNullable<ILabelPlacement['leader']>;
  readonly anchor: ILabelPoint;
  readonly side: GameSide;
}): React.ReactElement {
  if (!bends) {
    return (
      <line
        data-testid="tabletop-label-leader"
        x1={from.x - anchor.x}
        y1={from.y - anchor.y}
        x2={to.x - anchor.x}
        y2={to.y - anchor.y}
        stroke={PLATE_FILL}
        strokeWidth={1.7}
        strokeLinecap="round"
      />
    );
  }
  const points = [from, ...bends, to]
    .map((point) => `${point.x - anchor.x},${point.y - anchor.y}`)
    .join(' ');
  return (
    <>
      <polyline
        points={points}
        fill="none"
        stroke={PLATE_FILL}
        strokeWidth={3.5}
        strokeLinejoin="round"
      />
      <polyline
        data-testid="tabletop-label-leader"
        points={points}
        fill="none"
        stroke={tabletopSideColor(side)}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
    </>
  );
}

export function SideGlyph({
  side,
  plate,
}: {
  readonly side: GameSide;
  readonly plate: ILabelPlateMetrics;
}): React.ReactElement {
  const fill = tabletopSideColor(side);
  const cx = plate.glyphCx;
  const cy = plate.height / 2;
  const half = plate.glyphHalf;
  // A third side or later: a square carrying its letter.
  if (isExtraSide(side))
    return (
      <g data-testid="tabletop-label-side-other" data-side={side}>
        <rect
          x={cx - half}
          y={cy - half}
          width={half * 2}
          height={half * 2}
          fill={fill}
        />
        <text
          x={cx}
          y={cy}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={half * 1.9}
          fontWeight={800}
          fill={TARGET_INK}
          aria-hidden="true"
        >
          {freeForAllName(side).charAt(0)}
        </text>
      </g>
    );
  return side === GameSide.Player ? (
    <circle
      data-testid="tabletop-label-side-allied"
      cx={cx}
      cy={cy}
      r={half * 0.85}
      fill={fill}
    />
  ) : (
    <polygon
      data-testid="tabletop-label-side-opposing"
      points={`${cx},${cy - half} ${cx + half},${cy} ${cx},${cy + half} ${cx - half},${cy}`}
      fill={fill}
    />
  );
}

/** Four corner brackets around the tag rect plus a "Target" tab centred above it. */
export function TargetMarker({
  width,
  height,
}: {
  readonly width: number;
  readonly height: number;
}): React.ReactElement {
  const left = -TARGET_GAP;
  const top = -TARGET_GAP;
  const right = width + TARGET_GAP;
  const bottom = height + TARGET_GAP;
  const arm = Math.min(TARGET_ARM, (bottom - top) / 2);
  const d = [
    `M${left},${top + arm}V${top}H${left + arm}`,
    `M${right - arm},${top}H${right}V${top + arm}`,
    `M${right},${bottom - arm}V${bottom}H${right - arm}`,
    `M${left + arm},${bottom}H${left}V${bottom - arm}`,
  ].join('');
  const tabX = width / 2 - TARGET_CAPTION_WIDTH / 2;
  const tabY = top - TARGET_CAPTION_HEIGHT - LABEL_TARGET_MARKER.captionGap;
  return (
    <g data-testid="tabletop-label-target-marker" pointerEvents="none">
      <path
        d={d}
        fill="none"
        stroke={TARGET_INK}
        strokeWidth={4.5}
        strokeLinecap="square"
      />
      <path
        d={d}
        fill="none"
        stroke={TARGET_FILL}
        strokeWidth={2.5}
        strokeLinecap="square"
      />
      <rect
        x={tabX}
        y={tabY}
        width={TARGET_CAPTION_WIDTH}
        height={TARGET_CAPTION_HEIGHT}
        rx={3}
        fill={TARGET_FILL}
        stroke={TARGET_INK}
        strokeWidth={1}
      />
      <text
        data-testid="tabletop-label-target-caption"
        x={width / 2}
        y={tabY + TARGET_CAPTION_HEIGHT / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={TARGET_CAPTION_PX}
        fontWeight={800}
        letterSpacing={0.6}
        fill={TARGET_INK}
        aria-hidden="true"
      >
        Target
      </text>
    </g>
  );
}
