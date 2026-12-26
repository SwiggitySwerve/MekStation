import React from 'react';

import type { IUnitToken } from '@/types/gameplay';

import { usePrefersReducedMotion } from '@/hooks/useReducedMotion';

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
const PRONE_TAG_HEIGHT = 12;
const PRONE_TAG_WIDTH = 34;
const PRONE_TAG_FONT = 8;
/** The word stays readable on a phone; the cap keeps the tag over its unit. */
const PRONE_FONT_BOUNDS = { min: 11, max: 14, maxWorld: 26 };
const CHEVRON_HALF_WIDTH = 7;
const CHEVRON_HEIGHT = 9;

const proneTagScale = (scale: number): number =>
  cameraWorldSize(PRONE_TAG_FONT, scale, PRONE_FONT_BOUNDS) / PRONE_TAG_FONT;

/** The tag's room over the unit, for the names that must keep off it. */
export const proneTagBounds = (
  scale: number,
): { readonly top: number; readonly halfWidth: number } => ({
  top: MARKER_BASE_Y - PRONE_TAG_HEIGHT * proneTagScale(scale) - 1,
  halfWidth: (PRONE_TAG_WIDTH / 2) * proneTagScale(scale) + 1,
});

/**
 * Board-level status a player must read at a glance, for every unit type:
 * whose activation it is (side-coloured chevron) and posture (Prone tag).
 * Both are static shapes; only the chevron bobs, and not under reduced motion.
 */
export function TokenStatusMarkers({
  token,
}: {
  readonly token: IUnitToken;
}): React.ReactElement | null {
  const reducedMotion = usePrefersReducedMotion();
  const scale = useTabletopScale();
  // Words stay level however the camera is turned.
  const upright = useTabletopProjection()?.upright;
  if (token.isDestroyed) return null;
  const isProne = token.isProne === true;
  const isActive = token.isActiveUnit === true;
  if (!isProne && !isActive) return null;

  const tagScale = proneTagScale(scale);
  const chevronTipY = isProne
    ? MARKER_BASE_Y - PRONE_TAG_HEIGHT * tagScale - 3
    : MARKER_BASE_Y;

  return (
    <g pointerEvents="none" aria-hidden="true" transform={upright}>
      {isProne && (
        <g
          data-testid={`unit-prone-tag-${token.unitId}`}
          // Grows upward from its foot, off the unit.
          transform={`translate(0 ${MARKER_BASE_Y}) scale(${tagScale})`}
        >
          <rect
            x={-PRONE_TAG_WIDTH / 2}
            y={-PRONE_TAG_HEIGHT}
            width={PRONE_TAG_WIDTH}
            height={PRONE_TAG_HEIGHT}
            rx={3}
            fill="#f59e0b"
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
      )}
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
              fill={tokenSideBodyColor(token.side, false)}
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
