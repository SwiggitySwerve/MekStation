import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

import { useSideLook } from '../battleSidesContext';
import motion from '../effects/boardMotion.module.css';
import { MotionClip } from '../effects/MotionClip';
import {
  useTabletopProjection,
  useTabletopScale,
} from '../HexMapDisplay/TabletopContext';
import { cameraWorldSize } from '../turnSequence/movementTraceModel';
import { tokenSideBodyColor } from './tokenVisuals';

/** Top edge of the token chrome (HEX_SIZE 40 sprite plus selection ring). */
const MARKER_BASE_Y = -30;
export const PRONE_FILL = '#f59e0b';
const PRONE_TAG_HEIGHT = 12;
const PRONE_TAG_WIDTH = 34;
const PRONE_TAG_FONT = 8;
/** The word stays readable on a phone; the cap keeps the tag over its unit. */
const PRONE_FONT_BOUNDS = { min: 11, max: 14, maxWorld: 26 };
const CHEVRON_HALF_WIDTH = 7;
const CHEVRON_HEIGHT = 9;

const proneTagScale = (scale: number): number =>
  cameraWorldSize(PRONE_TAG_FONT, scale, PRONE_FONT_BOUNDS) / PRONE_TAG_FONT;

/** The tag's box over the unit's centre, in world units. */
export const proneTagRect = (scale: number) => {
  const k = proneTagScale(scale);
  return {
    x: (-PRONE_TAG_WIDTH / 2) * k,
    y: MARKER_BASE_Y - PRONE_TAG_HEIGHT * k,
    width: PRONE_TAG_WIDTH * k,
    height: PRONE_TAG_HEIGHT * k,
  };
};

/** "Prone" on its own over a unit, where no name label says it. */
export function ProneTag({
  unitId,
  scale,
}: {
  readonly unitId: string;
  readonly scale: number;
}): React.ReactElement {
  return (
    <g
      data-testid={`unit-prone-tag-${unitId}`}
      // Grows upward from its foot, off the unit.
      transform={`translate(0 ${MARKER_BASE_Y}) scale(${proneTagScale(scale)})`}
    >
      <rect
        x={-PRONE_TAG_WIDTH / 2}
        y={-PRONE_TAG_HEIGHT}
        width={PRONE_TAG_WIDTH}
        height={PRONE_TAG_HEIGHT}
        rx={3}
        fill={PRONE_FILL}
        stroke="#0f172a"
        strokeWidth={1}
      />
      <text
        x={0}
        y={-PRONE_TAG_HEIGHT / 2}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={PRONE_TAG_FONT}
        fontWeight="bold"
        fill="#0f172a"
      >
        Prone
      </text>
    </g>
  );
}

/**
 * Board-level status a player must read at a glance, for every unit type:
 * whose activation it is (side-coloured chevron) and posture (Prone tag; on
 * the tabletop the unit's name label says it, `TabletopLabels`).
 * Both are static shapes; only the chevron bobs, and not under reduced motion.
 */
export function TokenStatusMarkers({
  token,
}: {
  readonly token: IUnitToken;
}): React.ReactElement | null {
  const { paint } = useSideLook(token.side);
  const reducedMotion = usePrefersReducedMotion();
  const scale = useTabletopScale();
  // Words stay level however the camera is turned.
  const projection = useTabletopProjection();
  if (token.isDestroyed) return null;
  const isProne = token.isProne === true;
  const isActive = token.isActiveUnit === true;
  const tagged = isProne && !projection;
  if (!tagged && !isActive) return null;

  const chevronTipY = tagged ? proneTagRect(scale).y - 3 : MARKER_BASE_Y;

  return (
    <g pointerEvents="none" aria-hidden="true" transform={projection?.upright}>
      {tagged && <ProneTag unitId={token.unitId} scale={scale} />}
      {isActive && (
        <MotionClip
          x={-CHEVRON_HALF_WIDTH - 3}
          y={chevronTipY - CHEVRON_HEIGHT - 6}
          width={2 * CHEVRON_HALF_WIDTH + 6}
          height={CHEVRON_HEIGHT + 9}
          motion={reducedMotion ? undefined : motion.bob}
        >
          <g
            data-testid={`unit-active-marker-${token.unitId}`}
            data-side={token.side}
            data-reduced-motion={reducedMotion ? 'true' : undefined}
          >
            <path
              d={`M ${-CHEVRON_HALF_WIDTH} ${chevronTipY - CHEVRON_HEIGHT} L 0 ${chevronTipY} L ${CHEVRON_HALF_WIDTH} ${chevronTipY - CHEVRON_HEIGHT} Z`}
              fill={tokenSideBodyColor(paint, false)}
              stroke="#f8fafc"
              strokeWidth={1.5}
              strokeLinejoin="round"
            />
          </g>
        </MotionClip>
      )}
    </g>
  );
}
