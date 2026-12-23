/**
 * VehicleToken — renders a ground/VTOL vehicle on the hex map.
 *
 * Shape: rectangular base (wider than tall, like a tank silhouette).
 * Indicators:
 *   - Motion-type icon overlay (Tracked / Wheeled / Hover / VTOL / Naval / WiGE)
 *   - Front marker at the body's six-way hex facing
 *   - Optional turret arrow (rotated separately from body facing)
 *   - Destroyed state: cross overlay on a grey body
 *
 * @spec openspec/changes/add-per-type-hex-tokens/specs/tactical-map-interface/spec.md
 *        §Per-Type Token Rendering — Vehicle renders vehicle token
 *        §Per-Type Facing Rules — Vehicle uses 8-direction facing
 */

import React from 'react';

import type { IVehicleToken } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import {
  cardinal8ToRotationDeg,
  hex6ToRotationDeg,
} from '@/lib/gameplay/facingRules';
import { VehicleMotionType } from '@/types/gameplay';

import type { ITokenSharedProps } from './tokenTypes';

import { FrontMarker, tokenFrontPoints } from './FrontMarker';
import {
  DestroyedCrossOverlay,
  TOKEN_BODY_OUTLINE_COLOR,
  TOKEN_BODY_STROKE_WIDTH,
  TokenDesignationLabel,
  selectionTargetRingColor,
  tokenSideBodyColor,
} from './tokenVisuals';

// Token geometry — rectangular body fits inside the hex.
const BODY_W = HEX_SIZE * 0.9;
const BODY_H = HEX_SIZE * 0.6;
const RING_R = HEX_SIZE * 0.65;
const TURRET_R = HEX_SIZE * 0.18;

export interface VehicleTokenProps extends ITokenSharedProps {
  token: IVehicleToken;
}

/** Short text abbreviation for each motion type — shown inside the token body. */
function motionLabel(motionType: VehicleMotionType | undefined): string {
  switch (motionType) {
    case VehicleMotionType.Tracked:
      return 'TK';
    case VehicleMotionType.Wheeled:
      return 'WH';
    case VehicleMotionType.Hover:
      return 'HV';
    case VehicleMotionType.VTOL:
      return 'VT';
    case VehicleMotionType.Naval:
      return 'NV';
    case VehicleMotionType.WiGE:
      return 'WG';
    default:
      return 'TK';
  }
}

function formatVehicleAltitudeLabel(altitude: number): string {
  return altitude <= 0 ? 'HOV' : `ALT${altitude}`;
}

function isAltitudeBadgeMotion(
  motionType: VehicleMotionType | undefined,
): boolean {
  return (
    motionType === VehicleMotionType.VTOL ||
    motionType === VehicleMotionType.WiGE
  );
}

export const VehicleToken = React.memo(function VehicleToken({
  token,
  eventState,
}: VehicleTokenProps): React.ReactElement {
  const isDestroyed = token.isDestroyed || eventState.destroyed;
  const shouldRenderAltitudeBadge =
    isAltitudeBadgeMotion(token.vehicleMotionType) &&
    token.altitude !== undefined;

  const bodyColor = tokenSideBodyColor(token.side, isDestroyed);

  const ringColor = selectionTargetRingColor(token);

  // The body turns with the unit's hex facing; only the turret is 8-way.
  const bodyRotation = hex6ToRotationDeg(token.facing);

  // Turret facing: independent rotation if the vehicle has a turret.
  const turretRotation =
    token.turretFacing !== undefined
      ? cardinal8ToRotationDeg(token.turretFacing)
      : bodyRotation;

  return (
    <>
      {/* Selection / target ring */}
      <circle r={RING_R} fill="none" stroke={ringColor} strokeWidth={3} />

      {/* Rectangular body rotated to body facing */}
      <g transform={`rotate(${bodyRotation})`}>
        <rect
          x={-BODY_W / 2}
          y={-BODY_H / 2}
          width={BODY_W}
          height={BODY_H}
          rx={4}
          fill={bodyColor}
          stroke={TOKEN_BODY_OUTLINE_COLOR}
          strokeWidth={TOKEN_BODY_STROKE_WIDTH}
        />

        {!isDestroyed && (
          <FrontMarker
            points={tokenFrontPoints(HEX_SIZE * 0.85, BODY_H / 2 - 2)}
          />
        )}
      </g>

      {/* Motion-type label rendered after body so it stays legible */}
      <text
        y={2}
        textAnchor="middle"
        fontSize={9}
        fontWeight="bold"
        fill="white"
        style={{ pointerEvents: 'none' }}
      >
        {motionLabel(token.vehicleMotionType)}
      </text>

      {shouldRenderAltitudeBadge && (
        <g transform={`translate(${HEX_SIZE * 0.42}, ${-HEX_SIZE * 0.42})`}>
          <rect
            x={-15}
            y={-8}
            width={30}
            height={13}
            rx={3}
            fill={token.altitude === 0 ? '#475569' : '#1e293b'}
            opacity={0.86}
          />
          <text
            textAnchor="middle"
            fontSize={7}
            fontWeight="bold"
            fill={token.altitude === 0 ? '#cbd5e1' : '#fde68a'}
            dy={1}
            data-testid="vehicle-altitude-badge"
            data-vehicle-altitude-badge-motion={token.vehicleMotionType}
            data-vehicle-altitude-badge-altitude={token.altitude}
          >
            {formatVehicleAltitudeLabel(token.altitude ?? 0)}
          </text>
        </g>
      )}

      {/* Designation label below the body */}
      <TokenDesignationLabel y={BODY_H / 2 + 10} fontSize={8}>
        {token.designation}
      </TokenDesignationLabel>

      {/* Turret indicator — small circle + weapon arrow, rotated independently */}
      {token.turretFacing !== undefined && (
        <g transform={`rotate(${turretRotation})`}>
          <circle
            r={TURRET_R}
            fill="#374151"
            stroke="#1e293b"
            strokeWidth={1.5}
          />
          <line
            x1={0}
            y1={0}
            x2={0}
            y2={-(TURRET_R + 8)}
            stroke="white"
            strokeWidth={2}
            strokeLinecap="round"
          />
        </g>
      )}

      {/* Destroyed cross overlay */}
      {isDestroyed && (
        <DestroyedCrossOverlay xRadius={14} yRadius={10} strokeWidth={3} />
      )}
    </>
  );
});
