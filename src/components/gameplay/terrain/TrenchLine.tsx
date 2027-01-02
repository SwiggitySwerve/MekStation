/** The infantry trench as every battle map and the preview draw it: a narrow zigzag.
 * @spec docs/features/playing-a-battle.md
 */
import React from 'react';

import type { ITerrainFeature } from '@/types/gameplay';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay';

/** From corner to corner of a flat-top hex, round the hex's middle. */
export const TRENCH_POINTS: readonly (readonly [number, number])[] = [
  [-35, 0],
  [-25, -8],
  [-15, 8],
  [-5, -8],
  [5, 8],
  [15, -8],
  [25, 8],
  [35, 0],
];

/** The dark brown edge lies under the amber line. */
export const TRENCH_STROKES = [
  { color: '#451a03', width: 7 },
  { color: TERRAIN_COLORS[TerrainType.Trench], width: 3.4 },
] as const;

const TRENCH_D = `M${TRENCH_POINTS.map((point) => point.join(',')).join('L')}`;

export function hasTrench(
  features: readonly ITerrainFeature[] | undefined,
): boolean {
  return features?.some(({ type }) => type === TerrainType.Trench) ?? false;
}

/** Drawn round the origin; `x` and `y` move it to the middle of a hex. */
export function TrenchLine({
  x = 0,
  y = 0,
}: {
  readonly x?: number;
  readonly y?: number;
}): React.ReactElement {
  return (
    <g
      data-testid="trench-line"
      transform={`translate(${x} ${y})`}
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
      pointerEvents="none"
      aria-hidden="true"
    >
      {TRENCH_STROKES.map(({ color, width }) => (
        <path key={color} d={TRENCH_D} stroke={color} strokeWidth={width} />
      ))}
    </g>
  );
}
