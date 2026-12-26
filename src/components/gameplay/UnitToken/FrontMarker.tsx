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
 * Where a turned torso points: an open arrowhead in the side's colour. The
 * white and dark edges set it off from a body and ground of any colour, and
 * the solid dart stays the legs. A turn still being chosen is dotted.
 */
export function TorsoMarker({
  tip,
  facing,
  color,
  planned = false,
}: {
  readonly tip: number;
  readonly facing: Facing;
  readonly color: string;
  readonly planned?: boolean;
}): React.ReactElement {
  const points = `-10,${9 - tip} 0,${-tip} 10,${9 - tip}`;
  return (
    <g
      transform={`rotate(${hex6ToRotationDeg(facing)})`}
      pointerEvents="none"
      aria-hidden="true"
    >
      {[
        { stroke: OUTLINE, width: 10 },
        { stroke: HALO, width: 7.6 },
        {
          stroke: color,
          width: 3.6,
          testId: planned ? 'planned-torso-marker' : 'torso-marker',
        },
      ].map(({ stroke, width, testId }) => (
        <polyline
          key={width}
          data-testid={testId}
          points={points}
          fill="none"
          stroke={stroke}
          strokeWidth={width}
          // Five dots: both ends, the tip and the middle of each arm.
          strokeDasharray={planned ? '0.01 0.24' : undefined}
          pathLength={planned ? 1 : undefined}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      ))}
    </g>
  );
}
