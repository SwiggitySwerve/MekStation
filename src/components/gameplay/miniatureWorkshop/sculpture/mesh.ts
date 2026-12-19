/**
 * Closed sweep loops become indexed, crease-aware triangle skins. Pure
 * geometry for the sculpting primitives in `./sculpt`.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import type {
  IPartMesh,
  Vec3,
} from '@/components/gameplay/tabletop/mechKitParts';

import {
  normalize,
  type V3,
} from '@/components/gameplay/tabletop/mechMeshGround';

export type P = Vec3;
export type XY = readonly [number, number];
export type Loop = readonly P[];
/** Elevation, lateral and longitudinal centers, width, depth, roundness.
 * A roundness of one gives an ellipse. The optional gradients rake a seam. */
export type Station = readonly [
  z: number,
  x: number,
  y: number,
  width: number,
  depth: number,
  round?: number,
  rakeX?: number,
  rakeY?: number,
];

/** A skinned solid: its box in model units and its unit-box mesh. */
export interface ISkinnedSolid {
  readonly center: V3;
  readonly size: V3;
  readonly skin: IPartMesh;
}

export const UNIT = 0.56;
export const add = (a: P, b: P): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: P, b: P): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: P, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: P, b: P): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export function cross(a: P, b: P): V3 {
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}
const mean = (p: Loop): V3 =>
  mul(
    p.reduce<V3>((s, q) => add(s, q), [0, 0, 0]),
    1 / p.length,
  );
const mix2 = (a: XY, b: XY, t: number): XY => [
  a[0] + (b[0] - a[0]) * t,
  a[1] + (b[1] - a[1]) * t,
];

export function roundedProfile(
  station: Station,
  steps: number,
  ellipse: boolean,
): V3[] {
  const [z, cx, cy, w, d, round = 0.3, rx = 0, ry = 0] = station;
  const profile: V3[] = [];
  const r = ellipse ? 1 : Math.min(round, 0.99);
  for (let quadrant = 0; quadrant < 4; quadrant++) {
    const x0 = (quadrant === 0 || quadrant === 3 ? 1 : -1) * (1 - r);
    const y0 = (quadrant < 2 ? 1 : -1) * (1 - r);
    for (let j = 0; j < steps + (ellipse ? 0 : 1); j++) {
      const phi = ((quadrant + j / steps) * Math.PI) / 2;
      const x = w * 0.5 * (x0 + r * Math.cos(phi)),
        y = d * 0.5 * (y0 + r * Math.sin(phi));
      profile.push([cx + x, cy + y, z + x * rx + y * ry]);
    }
  }
  return profile;
}

/** Corner arcs are quadratic fillets joining the straight lands. */
export function fillet(
  outline: readonly XY[],
  radius: number,
  steps: number,
): XY[] {
  const n = outline.length;
  const area = outline.reduce(
    (a, p, i) =>
      a + p[0] * outline[(i + 1) % n][1] - p[1] * outline[(i + 1) % n][0],
    0,
  );
  const points = area > 0 ? outline : [...outline].reverse();
  if (radius <= 0) return [...points];
  const result: XY[] = [];
  for (let j = 0; j < n; j++) {
    const p = points[j],
      a = points[(j + n - 1) % n],
      b = points[(j + 1) % n];
    const tangent = (q: XY) =>
      mix2(p, q, Math.min(0.46, radius / Math.hypot(q[0] - p[0], q[1] - p[1])));
    const s = tangent(a),
      t = tangent(b);
    for (let i = 0; i <= steps; i++) {
      const r = i / steps;
      result.push(mix2(mix2(s, p, r), mix2(p, t, r), r));
    }
  }
  return result;
}

/** Cap a concave plate in its own plane. Project onto the normal of its
 * boundary instead of assuming that its average lies inside every edge. */
function triangulate(row: Loop, normal: P): number[][] {
  const remaining = row.map((_, i) => i),
    result: number[][] = [];
  const area = (a: number, b: number, c: number) =>
    dot(cross(sub(row[b], row[a]), sub(row[c], row[a])), normal);
  while (remaining.length > 3) {
    let ear = -1,
      best = 0;
    const n = remaining.length;
    for (let j = 0; j < n; j++) {
      const a = remaining[(j + n - 1) % n],
        b = remaining[j],
        c = remaining[(j + 1) % n];
      const weight = area(a, b, c);
      if (weight <= best) continue;
      if (
        remaining.some(
          (k) =>
            k !== a &&
            k !== b &&
            k !== c &&
            area(a, b, k) >= -1e-10 &&
            area(b, c, k) >= -1e-10 &&
            area(c, a, k) >= -1e-10,
        )
      )
        continue;
      best = weight;
      ear = j;
    }
    if (ear < 0) throw Error('Non-simple plate rim');
    result.push([
      remaining[(ear + n - 1) % n],
      remaining[ear],
      remaining[(ear + 1) % n],
    ]);
    remaining.splice(ear, 1);
  }
  return [...result, remaining];
}

/** Convert closed sweep loops to indexed triangles. Each vertex smooths
 * just the faces on its side of a crease. End caps have their own normals. */
export function skin(
  rows: readonly Loop[],
  flipped: boolean,
  id: string,
): ISkinnedSolid {
  const count = rows[0].length;
  if (count < 3 || rows.length < 2 || rows.some((r) => r.length !== count))
    throw Error('Bad section ' + id);
  const points = rows.flat();
  const lo: V3 = [Infinity, Infinity, Infinity],
    hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points)
    for (let a = 0; a < 3; a++) {
      lo[a] = Math.min(lo[a], p[a]);
      hi[a] = Math.max(hi[a], p[a]);
    }
  const size = sub(hi, lo),
    center = mul(add(lo, hi), 0.5);
  if (!(Math.min(...size) > 0)) throw Error('Empty solid ' + id);
  const positions: number[] = [],
    normals: number[] = [],
    indices: number[] = [];
  const vertex = (p: P, n: P) => {
    const i = positions.length / 3;
    for (let k = 0; k < 3; k++) {
      positions.push((p[k] - center[k]) / size[k]);
      normals.push(n[k]);
    }
    return i;
  };
  const face = (a: number, b: number, c: number) => {
    // Model -> tabletop reverses Y, mirrored local frames reverse X too.
    if (flipped) indices.push(a, b, c);
    else indices.push(a, c, b);
  };
  const sign = flipped ? -1 : 1;
  const faces: { verts: number[]; normal: V3 }[] = [];
  const incident = Array.from({ length: points.length }, () => [] as number[]);
  for (let r = 0; r < rows.length - 1; r++)
    for (let j = 0; j < count; j++) {
      const a = r * count + j,
        b = r * count + ((j + 1) % count),
        c = b + count,
        d = a + count;
      const normal = mul(
        normalize(cross(sub(points[c], points[a]), sub(points[d], points[b]))),
        sign,
      );
      const verts = [a, b, c, d];
      const fi = faces.push({ verts, normal }) - 1;
      for (const v of verts) incident[v].push(fi);
    }
  const lookup = incident.map(() => new Map<number, number>());
  for (const { verts, normal } of faces) {
    const [a, b, c, d] = verts.map((v) => {
      let mask = 0;
      const around = incident[v];
      const sum: V3 = [0, 0, 0];
      for (let k = 0; k < around.length; k++) {
        const n = faces[around[k]].normal;
        if (dot(n, normal) < 0.64) continue;
        mask |= 1 << k;
        sum[0] += n[0];
        sum[1] += n[1];
        sum[2] += n[2];
      }
      let index = lookup[v].get(mask);
      if (index === undefined) {
        index = vertex(points[v], normalize(sum));
        lookup[v].set(mask, index);
      }
      return index;
    });
    face(a, b, c);
    face(a, c, d);
  }
  for (const side of [-1, 1]) {
    const row = side < 0 ? rows[0] : rows[rows.length - 1];
    const m = mean(row);
    let n: V3 = [0, 0, 0];
    for (let i = 0; i < count; i++)
      n = add(n, cross(sub(row[i], m), sub(row[(i + 1) % count], m)));
    const axis = normalize(n),
      normal = mul(axis, side * sign);
    const ring = row.map((p) => vertex(p, normal));
    const triangle = (a: number, b: number, c: number) =>
      side < 0 ? face(a, c, b) : face(a, b, c);
    if (
      row.every(
        (p, j) =>
          dot(cross(sub(p, m), sub(row[(j + 1) % count], m)), axis) > 1e-8,
      )
    ) {
      const centerIndex = vertex(m, normal);
      for (let j = 0; j < count; j++)
        triangle(centerIndex, ring[j], ring[(j + 1) % count]);
    } else {
      for (const [a, b, c] of triangulate(row, axis))
        triangle(ring[a], ring[b], ring[c]);
    }
  }
  return {
    center: mul(center, UNIT),
    size: mul(size, UNIT),
    skin: {
      positions: new Float32Array(positions),
      normals: new Float32Array(normals),
      indices: new Uint32Array(indices),
    },
  };
}
