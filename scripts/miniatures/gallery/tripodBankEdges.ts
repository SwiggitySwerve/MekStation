/**
 * A coarse triangular chamfer sometimes crosses an original missile well.
 * Split its two incident faces together and leave the perimeter untouched.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3, Triangle } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { IMeasuredMouth } from './stockPieces';
import type { IRemoval, IStripResult } from './types';

import { frontFace } from './stripCandidates';
import { stripMesh, StripEdits, type IStripMesh } from './stripMesh';
import { wellGraph } from './stripWells';
import { along, patchSurface, type IWellGraph } from './stripWellsPatch';

type Face = readonly [number, number, number];

function obscured(
  mesh: IStripMesh,
  { origin: [x, y, z], radius }: IMeasuredMouth,
) {
  const blocked = new Set<number>();
  for (const [i, j] of [
    [0, 0],
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    const hit = frontFace(
      mesh,
      undefined,
      x + (i * radius) / 2,
      z + (j * radius) / 2,
      1,
    );
    if (hit.triangle !== undefined && hit.depth >= y) blocked.add(hit.triangle);
  }
  return [...blocked];
}

function split(
  graph: IWellGraph,
  edits: StripEdits,
  f: number,
  { origin: [x, , z], radius }: IMeasuredMouth,
) {
  const { mesh, points } = graph;
  const indices = (t: number) => [0, 1, 2].map((k) => mesh.indices[t * 3 + k]);
  const ids = indices(f);
  for (const [i, a] of ids.entries()) {
    const b = ids[(i + 1) % 3],
      c = ids[(i + 2) % 3];
    const u = points[a],
      v = points[b];
    const dx = v.x - u.x,
      dz = v.z - u.z;
    const ratio = ((x - u.x) * dx + (z - u.z) * dz) / (dx * dx + dz * dz);
    if (!(ratio > 0.2 && ratio < 0.8)) continue;
    const q = u.clone().lerp(v, ratio);
    const distance = Math.hypot(q.x - x, q.z - z);
    if (distance >= radius / 2 || distance < radius * 0.1) continue;
    const pair = along(graph, a, b);
    const g = pair.find((h) => h !== f);
    if (
      pair.length !== 2 ||
      g === undefined ||
      mesh.materialByTriangle[g] !== mesh.materialByTriangle[f]
    )
      continue;
    const next = indices(g),
      k = next.indexOf(b);
    if (next[(k + 1) % 3] !== a) continue;
    const d = next[(k + 2) % 3];
    q.x = x + ((q.x - x) * radius) / distance;
    q.z = z + ((q.z - z) * radius) / distance;
    const p = points.length;
    const data = { ...graph, points: [...points, q] };
    const faces: Face[] = [
      [a, p, c],
      [p, b, c],
      [b, p, d],
      [p, a, d],
    ];
    const normal = ([l, m, n]: Face) =>
      Triangle.getNormal(
        data.points[l],
        data.points[m],
        data.points[n],
        new Vector3(),
      );
    const affected = [f, g],
      ref: Face[] = [
        [a, b, c],
        [a, b, c],
        [b, a, d],
        [b, a, d],
      ];
    // When the edge belongs to a narrow bevel, follow the second edge too.
    // Moving only the front side could place the new point behind its wall.
    if (normal(faces[3]).dot(normal([b, a, d])) <= 0) {
      if (points[d].distanceTo(points[b]) > radius / 2) continue;
      const other = along(graph, a, d),
        h = other.find((i) => i !== g);
      if (
        other.length !== 2 ||
        h === undefined ||
        mesh.materialByTriangle[h] !== mesh.materialByTriangle[f]
      )
        continue;
      const third = indices(h),
        l = third.indexOf(d),
        e = third[(l + 2) % 3];
      if (third[(l + 1) % 3] !== a) continue;
      const second = q
        .clone()
        .addScaledVector(points[d].clone().sub(points[b]), ratio);
      data.points.push(second);
      const r = p + 1;
      faces.splice(3, 1, [p, r, d], [p, a, r], [d, r, e], [r, a, e]);
      ref.push([b, a, d], [d, a, e], [d, a, e]);
      affected.push(h);
    }
    if (faces.some((t, j) => normal(t).dot(normal(ref[j])) <= 0)) continue;
    const patch = patchSurface(data, mesh.materialByTriangle[f], faces);
    if (edits.closeWells(affected, patch, [])) return affected.length - 1;
  }
  return false;
}

export function restoreBankClearance(
  body: IStripResult['surfaces'],
  apertures: ReadonlyMap<IRemoval, readonly IMeasuredMouth[]>,
): Pick<IStripResult, 'surfaces' | 'removals'> | undefined {
  const mesh = stripMesh(body, G.Upper);
  const graph = wellGraph(mesh),
    edits = new StripEdits(mesh);
  const removals: IRemoval[] = [];
  for (const [root, bank] of apertures) {
    let restoredEdges = 0;
    for (const mouth of bank) {
      const blocked = obscured(mesh, mouth);
      if (!blocked.length) continue;
      if (blocked.length !== 1) return;
      const changed = split(graph, edits, blocked[0], mouth);
      if (!changed) return;
      restoredEdges += changed;
    }
    removals.push(restoredEdges ? { ...root, restoredEdges } : root);
  }
  const surfaces = edits.apply(body);
  const checked = stripMesh(surfaces, G.Upper);
  for (const bank of apertures.values())
    if (bank.some((m) => obscured(checked, m).length)) return;
  return { surfaces, removals };
}
