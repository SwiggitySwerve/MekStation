/**
 * A mirrored print can have inward-facing triangles and shading on one
 * independent part. An isolated part needs a closed solid corroborated by
 * its mate. Whole mirrored assemblies require a separate skin comparison.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import type { IStripMesh } from './stripMesh';

import { span } from './stripShellGeometry';

type Shell = IStripMesh['shells'][number];
type Body = readonly IMiniatureSurface[];

/** Count directed edges across materials. An even count alone would miss a
 * reversed panel. Reject point-only connections between distinct solids. */
export function winding(
  mesh: IStripMesh,
  shell: Shell,
): {
  readonly volume: number;
  readonly open: number;
  readonly closed: boolean;
  readonly reference: boolean;
} {
  const { positions, indices } = mesh;
  const n = positions.length / 3;
  const center = new Vector3(...shell.lo).lerp(new Vector3(...shell.hi), 0.5);
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  const edges = new Map<
    number,
    { face: number; balance: number; count: number }
  >();
  const parent = new Map<number, number>();
  function root(i: number) {
    while (parent.has(i)) {
      const next = parent.get(i)!;
      if (parent.has(next)) parent.set(i, parent.get(next)!);
      i = next;
    }
    return i;
  }
  let volume = 0,
    valid = true;
  for (const t of shell.triangles) {
    const i = 3 * t;
    a.fromArray(positions, 3 * indices[i]).sub(center);
    b.fromArray(positions, 3 * indices[i + 1]).sub(center);
    c.fromArray(positions, 3 * indices[i + 2]).sub(center);
    volume += a.dot(b.cross(c)) / 6;
    for (let j = 0; j < 3; j++) {
      const u = indices[i + j],
        v = indices[i + ((j + 1) % 3)];
      if (u === v) valid = false;
      const key = Math.min(u, v) * n + Math.max(u, v);
      const edge = edges.get(key) ?? { face: t, balance: 0, count: 0 };
      edge.count++;
      edge.balance += u < v ? 1 : -1;
      edges.set(key, edge);
      const x = root(edge.face),
        y = root(t);
      if (x !== y) parent.set(y, x);
    }
  }
  let open = 0;
  for (const edge of edges.values()) {
    if (edge.count === 1) open++;
    else if (edge.balance) valid = false;
  }
  const connected = parent.size + 1 === shell.triangles.length;
  return {
    volume,
    open,
    closed: valid && connected && !open,
    // Small source holes on the untouched reference may corroborate scale,
    // but can never qualify that shell itself for rewriting.
    reference: valid && connected && open <= edges.size / 100,
  };
}

/** Call only after proving the mirror. Exact welding keeps separate shells
 * disjoint. A conversion cap was added after mirroring and must keep its
 * original normals even if both halves of the limb have since been joined. */
export function reverseShells(
  body: Body,
  mesh: IStripMesh,
  shells: readonly Shell[],
  waist?: number,
): Body | undefined {
  if (
    !shells.length ||
    shells.some(
      (s) =>
        mesh.shells[s.id] !== s ||
        s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
  )
    return;
  const selected = new Set(shells.map((s) => s.id));
  let offset = 0;
  const result: IMiniatureSurface[] = [];
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3();
  const sum = new Vector3(),
    tmp = new Vector3();
  for (const s of body) {
    if (s.group !== mesh.group) {
      result.push(s);
      continue;
    }
    const start = offset;
    offset += s.indices.length / 3;
    const ids = mesh.shellByTriangle.subarray(start, offset);
    if (!ids.some((id) => selected.has(id))) {
      result.push(s);
      continue;
    }
    const indices = s.indices.slice(),
      normals = s.normals.slice();
    const vertices = new Set<number>();
    const caps = new Set<number>();
    for (let i = 0; i < indices.length; i += 3) {
      if (!selected.has(ids[i / 3])) continue;
      const u = indices[i],
        v = indices[i + 1],
        w = indices[i + 2];
      if (
        waist !== undefined &&
        [u, v, w].every((k) => s.positions[3 * k + 2] === waist)
      ) {
        caps.add(u).add(v).add(w);
        continue;
      }
      a.fromArray(s.positions, 3 * u);
      b.fromArray(s.positions, 3 * v).sub(a);
      c.fromArray(s.positions, 3 * w).sub(a);
      sum
        .fromArray(s.normals, 3 * u)
        .add(tmp.fromArray(s.normals, 3 * v))
        .add(tmp.fromArray(s.normals, 3 * w));
      if (b.cross(c).dot(sum) < 0) return;
      vertices.add(u).add(v).add(w);
      indices[i] = v;
      indices[i + 1] = u;
    }
    if ([...caps].some((id) => vertices.has(id))) return;
    for (const id of vertices)
      for (let j = 0; j < 3; j++) normals[3 * id + j] *= -1;
    result.push({ ...s, indices, normals });
  }
  return result;
}

export function correctMirror(
  body: Body,
  mesh: IStripMesh,
  a: Shell,
  b: Shell,
): { readonly surfaces: Body; readonly shell: Shell } | undefined {
  const close = (x: number, y: number) =>
    Math.min(x, y) > 0 && Math.min(x, y) >= 0.9 * Math.max(x, y);
  if (
    [0, 1, 2].some((i) => !close(span(a, i), span(b, i))) ||
    [a, b].some((s) => s.triangles.some((t) => mesh.protectedFaces.has(t)))
  )
    return;
  const [candidate, mate] = [a, b]
    .map((shell) => ({ shell, ...winding(mesh, shell) }))
    .sort((x, y) => x.volume - y.volume);
  if (
    !candidate.closed ||
    !mate.reference ||
    !close(-candidate.volume, mate.volume)
  )
    return;
  const { shell } = candidate;
  const surfaces = reverseShells(body, mesh, [shell]);
  if (surfaces) return { surfaces, shell };
}
