/**
 * AerospaceToken — renders an aerospace fighter on the hex map.
 *
 * Shape: triangular / wedge silhouette oriented along current heading.
 * Indicators:
 *   - Velocity vector arrow: length proportional to velocity, oriented along heading
 *   - Altitude badge: the altitude, or "GND", beside the wing clear of the dart
 *   - Landed visual distinction: velocity vector omitted, token desaturated
 */

import React from 'react';

import type { IAerospaceToken } from '@/types/gameplay';

import {
  useTabletopProjection,
  useTabletopScale,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { HEX_SIZE } from '@/constants/hexMap';
import {
  hex6ToRotationDeg,
  velocityVectorEndpoint,
} from '@/lib/battle-session/facingRules';

import type { ITokenSharedProps } from './tokenTypes';

import { useSideLook } from '../battleSidesContext';
import { FrontMarker, tokenFrontPoints } from './FrontMarker';
import {
  DestroyedCrossOverlay,
  TOKEN_BODY_OUTLINE_COLOR,
  TOKEN_BODY_STROKE_WIDTH,
  TokenDesignationLabel,
  landedAerospaceBodyColor,
  selectionTargetRingColor,
  tokenSideBodyColor,
} from './tokenVisuals';

const RING_R = HEX_SIZE * 0.7;
// Pixels added per velocity unit for the vector arrow.
const PX_PER_VELOCITY = 4;

export interface AerospaceTokenProps extends ITokenSharedProps {
  token: IAerospaceToken;
}

export const AerospaceToken = React.memo(function AerospaceToken({
  token,
  eventState,
}: AerospaceTokenProps): React.ReactElement {
  const { paint } = useSideLook(token.side);
  const isDestroyed = token.isDestroyed || eventState.destroyed;

  // altitude is wired from IAerospaceCombatState.altitude via the
  // unitStateToToken adapter.
  const altitude = token.altitude;
  // Hand-authored fixtures may still omit velocity; engine-backed tokens
  // receive this from IAerospaceCombatState.currentVelocity.
  const velocity = token.velocity ?? 0;
  const isLanded = altitude === 0;

  let bodyColor = tokenSideBodyColor(paint, isDestroyed);
  if (!isDestroyed && isLanded) {
    // Desaturate slightly for landed state.
    bodyColor = landedAerospaceBodyColor(paint);
  }

  const ringColor = selectionTargetRingColor(token);

  const headingDeg = hex6ToRotationDeg(token.facing);
  const projection = useTabletopProjection();
  const scale = useTabletopScale();
  const enlarged = scale > 0 && scale < 1 ? 1 / scale : 1;
  // Put the reading on the side away from the nose in screen space.
  // The inner edge stays past the wing even when the number scales up.
  const heading = (token.facing + (projection?.rotationStep ?? 0)) % 6;
  const side = heading === 1 || heading === 2 ? -1 : 1;
  const altitudeLabel = isLanded ? 'GND' : String(altitude);
  const width = 6 + altitudeLabel.length * 8;
  const badgeX = side * (18 + (width * enlarged) / 2);

  // Velocity vector endpoint (relative to token centre).
  const vecEnd = velocityVectorEndpoint(headingDeg, velocity, PX_PER_VELOCITY);

  return (
    <>
      <circle r={RING_R} fill="none" stroke={ringColor} strokeWidth={3} />

      {/* Wedge silhouette rotated to heading */}
      <g transform={`rotate(${headingDeg})`}>
        {/* Main delta-wing body */}
        <polygon
          points="0,-22 14,10 0,4 -14,10"
          fill={bodyColor}
          stroke={TOKEN_BODY_OUTLINE_COLOR}
          strokeWidth={TOKEN_BODY_STROKE_WIDTH}
        />
        {/* Canopy dot */}
        <circle cx={0} cy={-10} r={3} fill="white" opacity={0.8} />
        {!isDestroyed && (
          <FrontMarker points={tokenFrontPoints(HEX_SIZE * 0.85, 20)} />
        )}
      </g>

      {/* Velocity vector arrow — omitted when landed */}
      {!isLanded && velocity > 0 && (
        <line
          x1={0}
          y1={0}
          x2={vecEnd.x}
          y2={vecEnd.y}
          stroke="#facc15"
          strokeWidth={2}
          strokeLinecap="round"
          markerEnd="url(#vel-arrowhead)"
          data-testid="velocity-vector"
        />
      )}

      <g transform={projection?.upright} pointerEvents="none">
        <g transform={`translate(${badgeX} 0) scale(${enlarged})`}>
          <rect
            x={-width / 2}
            y={-8}
            width={width}
            height={16}
            rx={3}
            fill={isLanded ? '#475569' : '#1e293b'}
            opacity={0.85}
          />
          <text
            textAnchor="middle"
            fontSize={12}
            fontWeight="bold"
            fill={isLanded ? '#94a3b8' : '#fbbf24'}
            dy={4}
            data-testid="altitude-badge"
          >
            {altitudeLabel}
          </text>
        </g>

        <TokenDesignationLabel
          y={heading === 3 ? -16 : HEX_SIZE * 0.55}
          fontSize={8}
        >
          {token.designation}
        </TokenDesignationLabel>
      </g>

      {isDestroyed && <DestroyedCrossOverlay xRadius={12} strokeWidth={3} />}
    </>
  );
});
