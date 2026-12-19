/**
 * Cut a narrow light-catching edge on the display copy of a voxel plate.
 * Fit, clearance and equipment anchors always use the untouched grid.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { MechPartMaterial as M, type IMechPart } from '../mechKitParts';

export function finishSurfaces<T extends IMechPart>(
  parts: readonly T[],
): readonly T[] {
  return parts.map((part) => {
    if (part.bevel || part.material === M.Glint) return part;
    const thickness = Math.min(...part.size);
    const cut =
      part.material === M.Armor || part.material === M.Helmet ? 0.22 : 0.16;
    return { ...part, bevel: Math.min(1.5, thickness * cut) };
  });
}
