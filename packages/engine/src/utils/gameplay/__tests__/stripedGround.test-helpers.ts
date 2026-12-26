import type { IHex } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { coordToKey } from '../hexMath';

/** The straight stripes of heavy woods up to December 2026, as `presetGround`. */
export const stripedGround = (hexes: readonly IHex[], radius: number) =>
  new Map(
    hexes.map(({ coord }) => [
      coordToKey(coord),
      {
        terrain:
          (coord.q * 13 + coord.r * 19 + radius) % 3 === 0
            ? TerrainType.HeavyWoods
            : TerrainType.Clear,
        elevation: 0,
      },
    ]),
  );
