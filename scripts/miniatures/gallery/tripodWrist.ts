/**
 * A coarse wrist ring can contract to a triangle across the muzzle.
 * Reopen only that recess using the detailed print's lip vertices.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import {
  capLoops2D,
  type Uv2,
} from '@/components/gameplay/miniatureHierarchy/planarClip';

import type { StripEdits } from './stripMesh';
import type { IRemoval } from './types';

import { roundRing } from './barrelSections';
import { diskRim, patchSurface, type IWellGraph } from './stripWellsPatch';

type Triangle = readonly [number, number, number];

export function wristLip(
  graph: IWellGraph,
  part: number,
  root: IRemoval,
): { front: number; part: number; candidates: Vector3[] } | undefined {
  const { mesh, points } = graph;
  const [x, y, z] = root.center;
  const shell = mesh.shells[part];
  const ids = new Set(
    shell.triangles.flatMap((f) =>
      [0, 1, 2].map((k) => mesh.indices[3 * f + k]),
    ),
  );
  const candidates = [...ids]
    .map((i) => points[i])
    .filter(
      (p) =>
        p.y > y + root.width &&
        p.y < y + 1.6 * root.width &&
        Math.abs(Math.hypot(p.x - x, p.z - z) - root.width / 2) <
          root.width * 0.08,
    );
  if (!candidates.length) return;
  const front = Math.max(...candidates.map((p) => p.y));
  if (candidates.some((p) => Math.abs(p.y - front) > root.width * 0.0001))
    return;
  return { front, part, candidates };
}

type Lip = NonNullable<ReturnType<typeof wristLip>>;
export function reopenWrist(
  graph: IWellGraph,
  edits: StripEdits,
  root: IRemoval,
  low: Lip,
  high: Lip,
): IRemoval['wristRepair'] {
  const { mesh } = graph;
  const [x, y, z] = root.center;
  const ring = roundRing(high.candidates, Math.PI * 0.5);
  if (
    !ring ||
    high.candidates.length < 8 ||
    low.candidates.length !== 3 ||
    Math.abs(high.front - low.front) > root.width * 0.01 ||
    Math.abs(ring.x - x) > root.width * 0.02 ||
    Math.abs(ring.z - z) > root.width * 0.08 ||
    low.candidates.some(
      (p) => Math.abs(ring.distance(p) - ring.radius) > root.width * 0.025,
    )
  )
    return;
  const { front, part } = low;
  const shell = mesh.shells[part];
  const selected = new Set(
    shell.triangles.filter((f) =>
      [0, 1, 2].every((k) => {
        const p = graph.points[mesh.indices[3 * f + k]];
        return (
          (Math.abs(p.y - y) < 0.001 || Math.abs(p.y - front) < 0.001) &&
          Math.hypot(p.x - x, p.z - z) < ring.radius * 2.4
        );
      }),
    ),
  );
  const support = new Set<number>();
  const outer = diskRim(
    graph,
    { shell: part, normal: new Vector3(0, 1, 0), d: front },
    selected,
    0.001,
    support,
  );
  if (
    !outer ||
    outer.length < 5 ||
    outer.some(
      (i) =>
        Math.hypot(graph.points[i].x - x, graph.points[i].z - z) <
        ring.radius * 2,
    )
  )
    return;
  const materials = new Set(
    [...selected].map((f) => mesh.materialByTriangle[f]),
  );
  if (materials.size !== 1) return;
  const points = graph.points.slice();
  const rim = high.candidates
    .slice()
    .sort(
      (a, b) =>
        Math.atan2(a.z - ring.z, a.x - ring.x) -
        Math.atan2(b.z - ring.z, b.x - ring.x),
    );
  const mouth = rim.map((p) => points.push(new Vector3(p.x, front, p.z)) - 1);
  const base = rim.map((p) => points.push(new Vector3(p.x, y, p.z)) - 1);
  const uv = (i: number): Uv2 => [points[i].x, -points[i].z];
  const plate = capLoops2D([outer, mouth], uv),
    floor = capLoops2D([base.slice().reverse()], uv);
  if (
    plate.length !== outer.length + mouth.length ||
    floor.length !== base.length - 2
  )
    return;
  const triangles: Triangle[] = [...plate, ...floor];
  for (const [i, v] of mouth.entries()) {
    const j = (i + 1) % mouth.length;
    triangles.push([mouth[j], v, base[i]], [mouth[j], base[i], base[j]]);
  }
  const patch = patchSurface(
    { ...graph, points },
    [...materials][0],
    triangles,
  );
  if (edits.closeWells([...selected], patch, [...support]))
    return { removedTriangles: selected.size, capTriangles: triangles.length };
}
