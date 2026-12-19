/** Shared camera and detail defaults. Keep this module free of model geometry.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import type { VoxelDetail } from './types';

export const MINIATURE_DETAILS: readonly VoxelDetail[] = [1, 2, 4];
export const DEFAULT_MINIATURE_DETAIL: VoxelDetail = 4;
/** Matches the workshop's default three-quarter view. */
export const DEFAULT_MINIATURE_ANGLE = 143;

export function normalizeMiniatureAngle(angle: number): number {
  return ((Math.round(angle) % 360) + 360) % 360;
}
