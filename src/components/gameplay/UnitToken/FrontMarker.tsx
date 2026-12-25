/**
 * The one front marker for every unit token: a dart with a light halo around a
 * dark outline, so its shape reads on dark and light ground without colour.
 */
import React from 'react';

import type { Facing } from '@/types/gameplay';

import { hex6ToRotationDeg } from '@/lib/battle-session/facingRules';

const HALO = '#f8fafc';
const OUTLINE = '#05090c';

/** A dart from `tip` back to `base` pixels ahead of the centre, pointing up. */
export function tokenFrontPoints(tip: number, base: number): string {
  const wing = base + 1;
  return `0,${-tip} 11,${-base} 0,${-wing - 3} -11,${-base}`;
}

export function FrontMarker({
  points,
  degrees,
  fill = HALO,
  outline = OUTLINE,
  testId = 'front-marker',
}: {
  readonly points: string;
  /** Clockwise from up; omit when an ancestor already turns the marker. */
  readonly degrees?: number;
  readonly fill?: string;
  readonly outline?: string;
  readonly testId?: string;
}): React.ReactElement {
  return (
    <g
      transform={degrees === undefined ? undefined : `rotate(${degrees})`}
      pointerEvents="none"
      aria-hidden="true"
    >
      <polygon
        points={points}
        fill="none"
        stroke={HALO}
        strokeWidth={5}
        strokeLinejoin="round"
      />
      <polygon
        data-testid={testId}
        points={points}
        fill={fill}
        stroke={outline}
        strokeWidth={2.2}
        strokeLinejoin="round"
        pointerEvents="none"
        aria-hidden="true"
      />
    </g>
  );
}

/**
 * Where a turned torso points: an open arrowhead in the front marker's own
 * white and dark, so the solid dart stays the legs and the open one the torso.
 */
export function TorsoMarker({
  tip,
  facing,
}: {
  readonly tip: number;
  readonly facing: Facing;
}): React.ReactElement {
  const points = `-10,${9 - tip} 0,${-tip} 10,${9 - tip}`;
  return (
    <g
      transform={`rotate(${hex6ToRotationDeg(facing)})`}
      pointerEvents="none"
      aria-hidden="true"
    >
      {([OUTLINE, HALO] as const).map((stroke) => (
        <polyline
          key={stroke}
          data-testid={stroke === HALO ? 'torso-marker' : undefined}
          points={points}
          fill="none"
          stroke={stroke}
          strokeWidth={stroke === HALO ? 4 : 8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}
