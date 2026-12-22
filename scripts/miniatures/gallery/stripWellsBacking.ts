/**
 * A detachable launcher can repeat a set of blind holes already molded
 * into the arm. Keep the original raised rim and the seat at the measured
 * floors. Leaving the web at the lip would hide a different tube pattern.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Ray, Vector3 } from 'three';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IWellPatch } from './stripWellsPatch';

import { launcherOutline, type ILauncherOutline } from './launcherOutline';
import { wellGraph } from './stripWells';
import { diskRim, patchSurface, wellDepthFits } from './stripWellsPatch';
import { supportingPoint } from './stripWellsSupport';

type Backing = Pick<IWellPatch, 'patch' | 'support' | 'removed'>;

/** Undefined means the insert has no matching second pattern. Null means
 * there is a duplicate but we cannot remove it without risking the casing. */
export function backingWells(
  mesh: IStripMesh,
  {
    support: shell,
    shell: insert,
    center,
  }: Pick<ICandidate, 'support' | 'shell' | 'center'>,
  face: ILauncherOutline,
): Backing | null | undefined {
  const { frame, wells } = face;
  if (shell === undefined || !wells || wells.length < 4) return;
  const normal = new Vector3(...frame.forward);
  const sign = Math.sign(normal.y);
  const second = launcherOutline(mesh, shell, sign, wells.length);
  if (!second?.wells) return;
  // Each independently measured mouth must land inside exactly one of
  // the insert's bores, even if simplification made the rim triangular.
  const mouths = second.wells.map(
    ({ x, z }) => new Vector3(...applyFrame(second.frame, [x, 0, z])),
  );
  const lip = normal.dot(new Vector3(...frame.origin));
  const tolerance = Math.min(face.width, face.height) * 0.00001;
  if (
    mouths.some((p) => Math.abs(normal.dot(p) - lip) > tolerance) ||
    !wells.every(({ x, z, radius }) => {
      const at = new Vector3(...applyFrame(frame, [x, 0, z]));
      return mouths.filter((p) => p.distanceTo(at) < radius).length === 1;
    })
  )
    return;

  const contact = new Vector3(...center);
  const floor = normal.dot(contact);
  const depth = lip - floor;
  if (wells.some((w) => !wellDepthFits(depth, w.radius))) return null;
  const graph = wellGraph(mesh);
  const points = graph.points.slice();
  const { indices } = mesh;
  const drops = new Set<number>(),
    support = new Set<number>();
  const selected = (v: number) => {
    const d = normal.dot(points[v]);
    return Math.min(Math.abs(d - floor), Math.abs(d - lip)) < tolerance;
  };
  // A repeated plate must be a single intact two-level disk. The board
  // mesh can share a vertex between wells, so trace only the outside edge.
  for (const f of mesh.shells[shell].triangles) {
    const i = 3 * f;
    if (
      selected(indices[i]) &&
      selected(indices[i + 1]) &&
      selected(indices[i + 2])
    )
      drops.add(f);
  }
  const rim = diskRim(
    graph,
    { shell, normal, d: lip },
    drops,
    tolerance,
    support,
  );
  if (!rim) return null;
  // Only recess a local socket. A lip extending beyond the insert by
  // more than the recess depth may be the armor of the entire limb.
  const local = invertFrame(frame);
  for (const vertex of rim) {
    const [x, , z] = applyFrame(local, points[vertex].toArray());
    if (
      Math.abs(x) > face.width / 2 + depth ||
      Math.abs(z) > face.height / 2 + depth
    )
      return null;
  }
  const [first] = drops;
  const material = mesh.materialByTriangle[first];
  for (const f of drops)
    if (mesh.materialByTriangle[f] !== material) return null;
  // An enclosing forward wall is required. Recessing an exposed end
  // plate would run the new walls back through the outer armor.
  for (const f of support) {
    let raised = false;
    for (let j = 0; j < 3; j++)
      if (normal.dot(points[indices[3 * f + j]]) > lip + tolerance)
        raised = true;
    if (!raised) return null;
  }
  // The original floor under each opening must be at the actual support
  // depth before we use that same plane for the replacement.
  const ray = new Ray(new Vector3(), normal.clone().negate());
  const hit = new Vector3();
  for (const mouth of mouths) {
    ray.origin.copy(mouth).addScaledVector(normal, depth);
    let top = -Infinity;
    for (const f of drops) {
      const i = 3 * f;
      if (
        ray.intersectTriangle(
          points[indices[i]],
          points[indices[i + 1]],
          points[indices[i + 2]],
          false,
          hit,
        )
      )
        top = Math.max(top, normal.dot(hit));
    }
    if (Math.abs(top - floor) > tolerance) return null;
  }
  const bounds = new Box3();
  const bottom = rim.map((v) => {
    const p = points[v]
      .clone()
      .addScaledVector(normal, floor - normal.dot(points[v]));
    bounds.expandByPoint(points[v]).expandByPoint(p);
    return points.push(p) - 1;
  });
  const middle = points.push(contact) - 1;
  const caps: [number, number, number][] = [];
  for (const [i, a] of rim.entries()) {
    const j = (i + 1) % rim.length;
    const b = rim[j],
      c = bottom[j],
      d = bottom[i];
    const u = points[d].clone().sub(contact);
    const v = points[c].clone().sub(contact);
    if (u.cross(v).dot(normal) <= tolerance ** 2) return null;
    caps.push([a, b, c], [a, c, d], [d, c, middle]);
  }
  const data = { ...graph, points };
  const checked = supportingPoint(
    data,
    { shell, normal, d: floor },
    mouths.map((mouth) => ({ mouth, depth })),
    bounds,
    sign,
    new Set([...drops, ...mesh.shells[insert].triangles]),
    caps,
    support,
  );
  if (!checked) return null;
  return {
    removed: [...drops],
    support: [...support],
    patch: patchSurface(data, material, caps),
  };
}
