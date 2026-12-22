/**
 * Test a point against the triangles of one artist shell. The bounding
 * boxes only prune the search. The final distance is to the triangle.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Triangle, Vector3 } from 'three';

import type { IStripMesh } from './stripMesh';

import { shellTree } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];
type Tree = ReturnType<typeof shellTree>;

export function shellSkin(
  mesh: IStripMesh,
  shell: Shell,
): (point: Vector3, tolerance: number) => boolean {
  const tree = shellTree(mesh, shell.id);
  const near = new Vector3(),
    tri = new Triangle();
  function touches(node: Tree, point: Vector3, tolerance: number): boolean {
    if (node.box.distanceToPoint(point) > tolerance) return false;
    if (!node.items)
      return (
        touches(node.l!, point, tolerance) || touches(node.r!, point, tolerance)
      );
    return node.items.some(
      ({ pts }) =>
        tri
          .set(...pts)
          .closestPointToPoint(point, near)
          .distanceTo(point) <= tolerance,
    );
  }
  return (point, tolerance) => touches(tree, point, tolerance);
}
