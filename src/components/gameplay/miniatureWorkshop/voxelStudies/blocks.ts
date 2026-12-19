/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import {
  MechPartGroup,
  PartList,
  type IMechPart,
  type MechPartMaterial,
  type Vec3,
} from '../../tabletop/mechKitParts';

/**
 * Author each solid run of like-painted voxels as one cuboid. Corners are
 * grid lines [low, high), so adjacent blocks share a face without overlap.
 * The projector sees the merged boxes and never needs to visit every cell.
 */
function layer(list: PartList, group: MechPartGroup) {
  function box(id: string, paint: MechPartMaterial, low: Vec3, high: Vec3) {
    const [x, y, z] = low;
    const [w, d, h] = [high[0] - x, high[1] - y, high[2] - z];
    list.add(id, paint, group, [x + w / 2, y + d / 2, z + h / 2], [w, d, h], 0);
  }

  // Supply the figure's right half. Positive stride leads with its left foot.
  function pair(
    id: string,
    paint: MechPartMaterial,
    low: Vec3,
    high: Vec3,
    stride = 0,
  ) {
    const [x0, y0, z0] = low;
    const [x1, y1, z1] = high;
    box(id + '-l', paint, [-x1, y0 + stride, z0], [-x0, y1 + stride, z1]);
    box(id + '-r', paint, [x0, y0 - stride, z0], [x1, y1 - stride, z1]);
  }

  return { box, pair };
}

export type VoxelLayer = ReturnType<typeof layer>;

interface IVoxelStudy {
  readonly lower: VoxelLayer;
  readonly upper: VoxelLayer;
  readonly parts: readonly IMechPart[];
}

export function voxelStudy(): IVoxelStudy {
  const list = new PartList();
  return {
    lower: layer(list, MechPartGroup.Lower),
    upper: layer(list, MechPartGroup.Upper),
    parts: list.parts,
  };
}
