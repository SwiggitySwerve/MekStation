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

import {
  useTabletopProjection,
  useTabletopScale,
} from '@/components/gameplay/HexMapDisplay/TabletopContext';
import { HEX_SIZE } from '@/constants/hexMap';
import { hex6ToRotationDeg } from '@/lib/battle-session/facingRules';
import { VehicleMotionType } from '@/types/gameplay';

import type { ITokenSharedProps } from './tokenTypes';

import { useSideLook } from '../battleSidesContext';
import { miniaturePalette } from '../sprites/mechMiniatureProfiles';
import { FrontMarker, tokenFrontPoints } from './FrontMarker';
import {
  DestroyedCrossOverlay,
  TOKEN_BODY_OUTLINE_COLOR,
  TOKEN_BODY_STROKE_WIDTH,
  TokenDesignationLabel,
  selectionTargetRingColor,
  tokenSideBodyColor,
} from './tokenVisuals';
import { BODY_W, BODY_H, RING_R } from './vehicleGeometry';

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

/**
 * A figure and the number of units aboard, at the corner without the altitude.
 * It stands upright however the board is turned, and stays as large as other
 * small text when the board is zoomed out.
 */
function PassengersBadge({
  count,
  sideColor,
}: {
  readonly count: number;
  readonly sideColor: string;
}): React.ReactElement {
  const upright = useTabletopProjection()?.upright;
  const scale = useTabletopScale();
  const enlarged = scale > 0 && scale < 1 ? 1 / scale : 1;
  return (
    <g transform={upright} data-testid="vehicle-passengers-badge">
      <g
        transform={`translate(${-HEX_SIZE * 0.42} ${-HEX_SIZE * 0.42}) scale(${enlarged})`}
      >
        <rect
          x={-15}
          y={-9}
          width={30}
          height={18}
          rx={4}
          fill="#0f172a"
          stroke={sideColor}
          strokeWidth={2}
        />
        <circle cx={-6.5} cy={-3.5} r={2.75} fill="#f8fafc" />
        <path d="M -11 6 a 4.5 5.5 0 0 1 9 0 Z" fill="#f8fafc" />
        <text
          x={6}
          textAnchor="middle"
          dominantBaseline="central"
          fontSize={13}
          fontWeight="bold"
          fill="#f8fafc"
        >
          {count}
        </text>
      </g>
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
  const { paint } = useSideLook(token.side);
  const isDestroyed = token.isDestroyed || eventState.destroyed;
  const shouldRenderAltitudeBadge =
    isAltitudeBadgeMotion(token.vehicleMotionType) &&
    token.altitude !== undefined;

  const projection = useTabletopProjection();
  const team = projection && miniaturePalette({ side: paint, isDestroyed });
  const bodyColor = team?.accent ?? tokenSideBodyColor(paint, isDestroyed);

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
          fill={team?.base ?? bodyColor}
          stroke={team?.accent ?? TOKEN_BODY_OUTLINE_COLOR}
          strokeWidth={TOKEN_BODY_STROKE_WIDTH}
        />

        {!isDestroyed && (
          <FrontMarker
            points={
              team
                ? tokenFrontPoints(RING_R, BODY_H / 2)
                : tokenFrontPoints(HEX_SIZE * 0.85, BODY_H / 2 - 2)
            }
            fill={team?.accent}
            outline={team?.keyline}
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
        y={projection ? 3 : 2}
        transform={projection?.upright}
        paintOrder="stroke"
        stroke={team?.base}
        strokeWidth={team ? 3 : undefined}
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
        <PassengersBadge count={token.passengersAboard} sideColor={bodyColor} />
      )}

      {!projection && (
        <TokenDesignationLabel y={BODY_H / 2 + 10} fontSize={8}>
          {token.designation}
        </TokenDesignationLabel>
      )}

      {isDestroyed && (
        <DestroyedCrossOverlay xRadius={14} yRadius={10} strokeWidth={3} />
      )}
    </>
  );
});
