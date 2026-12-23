/**
 * The one front marker for every unit token: a dart with a light halo around a
 * dark outline, so its shape reads on dark and light ground without colour.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
import React from 'react';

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
