/** @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md */
import type {
  MechPartGroup,
  MechPartMaterial,
  PartList,
  Vec3,
} from '../tabletop/mechKitParts';

// Rotate the z axis onto a segment between two mechanical joints.
export function addStrut(
  list: PartList,
  id: string,
  a: Vec3,
  b: Vec3,
  width: number,
  depth: number,
  material: MechPartMaterial,
  group: MechPartGroup,
): void {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2];
  const length = Math.hypot(dx, dy, dz);
  if (length < 0.001) return;
  const deg = 180 / Math.PI;
  list.add(
    id,
    material,
    group,
    [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    [width, depth, length + 0.8],
    width * 0.22,
    { pitch: Math.asin(dy / length) * deg, roll: Math.atan2(dx, dz) * deg },
  );
}
