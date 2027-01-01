import type { IHexCoordinate } from '@/types/gameplay';
import type { MapEdge } from '@/types/gameplay/GameSessionStatusEvents';

import { type IBoardSize, stepsToEdge } from './boardShape';

/** Whether a unit stands on an edge of the board. Never without an edge. */
export function hasReachedEdge(
  position: IHexCoordinate,
  edge: MapEdge | null,
  size: IBoardSize,
): boolean {
  return edge !== null && stepsToEdge(size, position, edge) <= 0;
}
