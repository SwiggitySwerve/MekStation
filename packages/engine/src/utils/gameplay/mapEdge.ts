import type { IHexCoordinate } from '@/types/gameplay';

import { type BoardEdge, type IBoardSize, stepsToEdge } from './boardShape';

/** Whether a unit stands on an edge of the board. Never without an edge. */
export function hasReachedEdge(
  position: IHexCoordinate,
  edge: BoardEdge | null,
  size: IBoardSize,
): boolean {
  return edge !== null && stepsToEdge(size, position, edge) <= 0;
}
