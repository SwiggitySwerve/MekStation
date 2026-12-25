import type { IHexCoordinate } from '@/types/gameplay';

/**
 * Whether a unit stands on the outermost row or column of an edge: north is
 * `r === -mapRadius`, south `r === mapRadius`, west `q === -mapRadius` and east
 * `q === mapRadius`. Never without an edge.
 */
export function hasReachedEdge(
  position: IHexCoordinate,
  edge: 'north' | 'south' | 'east' | 'west' | null,
  mapRadius: number,
): boolean {
  switch (edge) {
    case 'north':
      return position.r <= -mapRadius;
    case 'south':
      return position.r >= mapRadius;
    case 'east':
      return position.q >= mapRadius;
    case 'west':
      return position.q <= -mapRadius;
    case null:
    default:
      return false;
  }
}
