import type { IHex } from '@/types/gameplay';

import { TerrainType } from '@/types/gameplay';

/** An unoccupied hex; clear and level unless told otherwise. */
export function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

/** A level hex at the origin with the given terrain tag. */
export const originHex = (terrain: string): IHex => makeHex(0, 0, terrain);
