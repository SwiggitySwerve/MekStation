/**
 * Separate a measured casting joined to the hull at one vertex. Remove
 * incidental triangles only when all three corners belong to the insert.
 * Every edge of the remaining casting must stay intact.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, type Vector3 } from 'three';

import type { IStripMesh } from './stripMesh';
import type { IWellGraph } from './stripWellsPatch';

import { intact, type components } from './bayComponents';
import { panelTopology } from './chestWells';

export function pointInsert(
  data: IWellGraph,
  { triangles, vertices, box }: ReturnType<typeof components>[number],
  contact: (p: Vector3) => boolean,
  extra?: (points: Vector3[]) => boolean,
): { mesh: IStripMesh; id: number } | undefined {
  const source = data.mesh;
  const drops = new Set(triangles);
  const { corners } = panelTopology(data);
  const owner = source.shellByTriangle[triangles[0]];
  const host = source.shells[owner];
  const retained = host.triangles.filter((f) => {
    if (drops.has(f)) return false;
    const ids = corners(f);
    if (!ids.every((v) => vertices.has(v))) return true;
    if (extra && !extra(ids.map((v) => data.points[v]))) return true;
    drops.add(f);
    return false;
  });
  if (
    !intact(data, drops) ||
    [...drops].some((f) => source.protectedFaces.has(f))
  )
    return;
  if (!retained.length) return { mesh: source, id: owner };
  const body = new Box3(),
    joins = new Set<number>();
  for (const f of retained)
    for (const v of corners(f)) {
      body.expandByPoint(data.points[v]);
      if (vertices.has(v)) joins.add(v);
    }
  const [joint] = joins;
  if (joins.size !== 1 || !contact(data.points[joint])) return;
  const shells = source.shells.slice();
  shells[owner] = {
    id: owner,
    triangles: retained,
    lo: body.min.toArray(),
    hi: body.max.toArray(),
  };
  const id = shells.length;
  shells.push({
    id,
    triangles: [...drops].sort((a, b) => a - b),
    lo: box.min.toArray(),
    hi: box.max.toArray(),
  });
  const shellByTriangle = source.shellByTriangle.slice();
  for (const t of drops) shellByTriangle[t] = id;
  return { mesh: { ...source, shells, shellByTriangle }, id };
}
