/** Shared camera and detail defaults. Keep this module free of model geometry.
 */
import type { IMiniatureMount, VoxelDetail } from './types';

export function mountPlacement(mount: IMiniatureMount): string {
  const where = mount.location ?? 'Unassigned';
  return mount.isRearMounted ? where + ' · Rear' : where;
}

export function mountLabel(mount: IMiniatureMount, number = ''): string {
  return mount.name + number + ' · ' + mountPlacement(mount);
}

export const MINIATURE_DETAILS: readonly VoxelDetail[] = [1, 2, 4];
export const DEFAULT_MINIATURE_DETAIL: VoxelDetail = 4;
/** Matches the workshop's default three-quarter view. */
export const DEFAULT_MINIATURE_ANGLE = 143;

export function normalizeMiniatureAngle(angle: number): number {
  return ((Math.round(angle) % 360) + 360) % 360;
}
