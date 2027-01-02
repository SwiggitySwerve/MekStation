/** The height of an aircraft, on its token and beside its figure in 3D. */
import React from 'react';

import type { IAerospaceToken, IVehicleToken } from '@/types/gameplay';

import { HEX_SIZE } from '@/constants/hexMap';
import { VehicleMotionType } from '@/types/gameplay';

/** The altitude of a fighter, or "GND", beside the wing clear of the dart. */
export function AerospaceAltitudeBadge({
  altitude,
  facing,
  rotationStep,
  scale,
}: Pick<IAerospaceToken, 'altitude' | 'facing'> & {
  readonly rotationStep: number;
  /** Screen pixels of one map unit. */
  readonly scale: number;
}): React.ReactElement {
  const isLanded = altitude === 0;
  const enlarged = scale > 0 && scale < 1 ? 1 / scale : 1;
  // Put the reading on the side away from the nose in screen space.
  // The inner edge stays past the wing even when the number scales up.
  const heading = (facing + rotationStep) % 6;
  const side = heading > 0 && heading < 3 ? -1 : 1;
  const altitudeLabel = isLanded ? 'GND' : String(altitude);
  const width = 6 + altitudeLabel.length * 8;
  const badgeX = side * (18 + (width * enlarged) / 2);
  return (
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

/** The altitude of a VTOL or WiGE vehicle; nothing for one on the ground. */
export function VehicleAltitudeBadge({
  altitude,
  vehicleMotionType,
}: Pick<
  IVehicleToken,
  'altitude' | 'vehicleMotionType'
>): React.ReactElement | null {
  if (!isAltitudeBadgeMotion(vehicleMotionType) || altitude === undefined)
    return null;
  return (
    <g transform={`translate(${HEX_SIZE * 0.42}, ${-HEX_SIZE * 0.42})`}>
      <rect
        x={-15}
        y={-8}
        width={30}
        height={13}
        rx={3}
        fill={altitude === 0 ? '#475569' : '#1e293b'}
        opacity={0.86}
      />
      <text
        textAnchor="middle"
        fontSize={7}
        fontWeight="bold"
        fill={altitude === 0 ? '#cbd5e1' : '#fde68a'}
        dy={1}
        data-testid="vehicle-altitude-badge"
        data-vehicle-altitude-badge-motion={vehicleMotionType}
        data-vehicle-altitude-badge-altitude={altitude}
      >
        {formatVehicleAltitudeLabel(altitude)}
      </text>
    </g>
  );
}
