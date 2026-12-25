import type { IGameSession, IHexGrid } from '@/types/gameplay';

import { createHex } from '../hexGrid';

/** A board whose only water is under one unit. */
export function waterUnder(
  { currentState }: IGameSession,
  unitId: string,
  depth: number,
): IHexGrid {
  const { position } = currentState.units[unitId]!;
  return {
    config: { radius: 20 },
    hexes: new Map([
      [
        `${position.q},${position.r}`,
        { ...createHex(position), terrain: `water:${depth}` },
      ],
    ]),
  };
}
