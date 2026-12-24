import type { Mesh, Vec3 } from '../mesh';

import { alongLine } from '../plates';
import { place } from '../solids';

// Size the armour in each joint's local frame. Joint centres are in body units.
export const limbScale = 0.938;
export const limbPart = (mesh: Mesh): Mesh => place(mesh, { scale: limbScale });
export function segment(a: Vec3, b: Vec3, front?: Vec3): (mesh: Mesh) => Mesh {
  const orient = alongLine(a, b, front);
  return (mesh: Mesh) => orient(limbPart(mesh));
}
