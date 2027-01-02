/** The rampart as the 2D map and Tabletop draw it: the hatched bank of the preview, as wide as its hex.
 * @spec docs/features/playing-a-battle.md
 */
import React from 'react';

import type { ITerrainFeature } from '@/types/gameplay';

import { TERRAIN_COLORS } from '@/constants/terrain';
import { TerrainType } from '@/types/gameplay';

const EDGE = '#451a03';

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
      stroke={EDGE}
      strokeWidth={4}
      strokeLinecap="round"
      strokeLinejoin="round"
      pointerEvents="none"
      aria-hidden="true"
    >
      <path
        d="M-29 17L-22 -21H22L29 17Z"
        fill={TERRAIN_COLORS[TerrainType.Rampart]}
      />
      <path d="M-17 -11L-21 8M-8.5 -11L-10.5 8M0 -11V8M8.5 -11L10.5 8M17 -11L21 8" />
    </g>
  );
}
