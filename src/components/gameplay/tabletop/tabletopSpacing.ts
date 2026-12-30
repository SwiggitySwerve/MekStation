import type { ITabletopProjection } from '@/components/gameplay/HexMapDisplay/tabletopProjection';

/** Match the unit's own place in a shared hex when positioning its labels. */
export function miniatureTransform(
  projection: ITabletopProjection,
  dx: number,
): string {
  return dx
    ? projection.upright + ' translate(' + dx + ' 0)'
    : projection.upright;
}
