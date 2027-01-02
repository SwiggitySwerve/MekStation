/** The rampart as the battle maps draw it: the hatched bank of the preview, as wide as its hex.
 * @spec docs/features/playing-a-battle.md
 */
import React from 'react';

import type { ITerrainFeature } from '@/types/gameplay';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay';

export const RAMPART_EDGE = '#451a03';

type Point = readonly [x: number, y: number];

/** The outline, from the foot of the bank on the left round to the right. */
export const RAMPART_BANK: readonly Point[] = [
  [-29, 17],
  [-22, -21],
  [22, -21],
  [29, 17],
];

/** The hatching that runs down the bank. */
export const RAMPART_HATCHES: readonly (readonly [from: Point, to: Point])[] = [
  [
    [-17, -11],
    [-21, 8],
  ],
  [
    [-8.5, -11],
    [-10.5, 8],
  ],
  [
    [0, -11],
    [0, 8],
  ],
  [
    [8.5, -11],
    [10.5, 8],
  ],
  [
    [17, -11],
    [21, 8],
  ],
];

const line = (points: readonly Point[]): string =>
  `M${points.map((point) => point.join(' ')).join('L')}`;
const BANK_D = `${line(RAMPART_BANK)}Z`;
const HATCHES_D = RAMPART_HATCHES.map(line).join('');

export function hasRampart(
  features: readonly ITerrainFeature[] | undefined,
): boolean {
  return features?.some(({ type }) => type === TerrainType.Rampart) ?? false;
}

/**
 * Drawn round the origin; `x` and `y` move it to the middle of a hex. Its four
 * corners show beside a unit that stands on it.
 */
export function RampartBank({
  x = 0,
  y = 0,
}: {
  readonly x?: number;
  readonly y?: number;
}): React.ReactElement {
  return (
    <g
      data-testid="rampart-bank"
      transform={`translate(${x} ${y})`}
      stroke={RAMPART_EDGE}
      strokeWidth={4}
      strokeLinecap="round"
      strokeLinejoin="round"
      pointerEvents="none"
      aria-hidden="true"
    >
      <path d={BANK_D} fill={TERRAIN_COLORS[TerrainType.Rampart]} />
      <path d={HATCHES_D} />
    </g>
  );
}
