/**
 * VehicleToken — renders a ground/VTOL vehicle on the hex map.
 *
 * Shape: rectangular base (wider than tall, like a tank silhouette).
 * Indicators:
 *   - Motion-type icon overlay (Tracked / Wheeled / Hover / VTOL / Naval / WiGE)
 *   - Front marker at the body's six-way hex facing
 *   - Turret arrows at the six-way hex side each turret faces
 *   - Destroyed state: cross overlay on a grey body
 */

import React from 'react';

import type { IVehicleToken } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { hex6ToRotationDeg } from '@/lib/battle-session/facingRules';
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
const DUAL_TURRET_R = HEX_SIZE * 0.12;
/** How far each of two turrets sits from the middle, along the hull. */
const DUAL_TURRET_OFFSET = HEX_SIZE * 0.2;

export interface VehicleTokenProps extends ITokenSharedProps {
  token: IVehicleToken;
}

/** One turret: its ring on the hull and a barrel toward the side it faces. */
function Turret({
  testId,
  facing,
  bodyRotation,
  offset,
  radius,
}: {
  readonly testId: string;
  readonly facing: number;
  readonly bodyRotation: number;
  readonly offset: number;
  readonly radius: number;
}): React.ReactElement {
  return (
    <g
      transform={`rotate(${bodyRotation}) translate(0, ${offset}) rotate(${hex6ToRotationDeg(facing) - bodyRotation})`}
      data-testid={testId}
      data-turret-facing={facing}
    >
      <circle r={radius} fill="#374151" stroke="#1e293b" strokeWidth={1.5} />
      {/* A dark edge keeps the barrel visible over the white front marker. */}
      {(['#1e293b', 'white'] as const).map((stroke) => (
        <line
          key={stroke}
          x1={0}
          y1={-radius}
          x2={0}
          y2={-(radius + 11)}
          stroke={stroke}
          strokeWidth={stroke === 'white' ? 3 : 6}
          strokeLinecap="round"
        />
      ))}
    </g>
  );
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

/** A figure and the number of units aboard, at the corner without the altitude. */
function PassengersBadge({
  count,
}: {
  readonly count: number;
}): React.ReactElement {
  return (
    <g
      transform={`translate(${-HEX_SIZE * 0.42}, ${-HEX_SIZE * 0.42})`}
      data-testid="vehicle-passengers-badge"
    >
      <rect
        x={-11}
        y={-8}
        width={22}
        height={14}
        rx={3}
        fill="#1e293b"
        stroke="#f8fafc"
        strokeWidth={1}
      />
      <circle cx={-4.5} cy={-3.5} r={2} fill="#fde68a" />
      <path d="M -8 4 a 3.5 4 0 0 1 7 0 Z" fill="#fde68a" />
      <text
        x={5}
        y={2.5}
        textAnchor="middle"
        fontSize={9}
        fontWeight="bold"
        fill="#fde68a"
      >
        {count}
      </text>
    </g>
  );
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

  const bodyRotation = hex6ToRotationDeg(token.facing);
  const hasTwoTurrets = token.frontTurretFacing !== undefined;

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

      {token.turretFacing !== undefined && (
        <Turret
          testId="vehicle-turret"
          facing={token.turretFacing}
          bodyRotation={bodyRotation}
          offset={hasTwoTurrets ? DUAL_TURRET_OFFSET : 0}
          radius={hasTwoTurrets ? DUAL_TURRET_R : TURRET_R}
        />
      )}
      {token.frontTurretFacing !== undefined && (
        <Turret
          testId="vehicle-front-turret"
          facing={token.frontTurretFacing}
          bodyRotation={bodyRotation}
          offset={-DUAL_TURRET_OFFSET}
          radius={DUAL_TURRET_R}
        />
      )}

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

      {!isDestroyed && token.passengersAboard && (
        <PassengersBadge count={token.passengersAboard} />
      )}

      {/* Designation label below the body */}
      <TokenDesignationLabel y={BODY_H / 2 + 10} fontSize={8}>
        {token.designation}
      </TokenDesignationLabel>

      {/* Destroyed cross overlay */}
      {isDestroyed && (
        <DestroyedCrossOverlay xRadius={14} yRadius={10} strokeWidth={3} />
      )}
    </>
  );
});
