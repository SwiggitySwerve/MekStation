/**
 * Close the boundary a planar trim leaves: trace directed loops on the plane
 * and fill each outline, with the holes inside it, by flat triangles that
 * face the removal side.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { ShapeUtils, Vector2 } from 'three';

import {
  liveEdges,
  loopArea,
  planeFrame as sharedPlaneFrame,
  type ILiveEdges,
  type IPlaneFrame,
  type Uv2 as Uv,
} from '@/components/gameplay/miniatureHierarchy/planarClip';

import {
  TrimError,
  TrimFailure,
  type ITrimCap,
  type TrimVec,
} from './trimTypes';

export { liveEdges, loopArea, type ILiveEdges, type IPlaneFrame, type Uv };

/** A right-handed frame on the plane: `u × v = normal`. Delegates math to the
 * single owner in `miniatureHierarchy/planarClip.ts` while preserving
 * `TrimError(TrimFailure.Input)` for offline trim callers. */
export function planeFrame(point: TrimVec, normal: TrimVec): IPlaneFrame {
  try {
    return sharedPlaneFrame(point, normal);
  } catch (error) {
    throw new TrimError(
      TrimFailure.Input,
      error instanceof Error ? error.message : String(error),
    );
  }
}

function inside(point: Uv, loop: readonly number[], uv: (n: number) => Uv) {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = uv(loop[i]),
      [xj, yj] = uv(loop[j]);
    if (
      yi > point[1] !== yj > point[1] &&
      point[0] < ((xj - xi) * (point[1] - yi)) / (yj - yi) + xi
    )
      hit = !hit;
  }
  return hit;
}

const fmt = (p: TrimVec) => '[' + p.map((v) => v.toFixed(3)).join(', ') + ']';

/**
 * Trace directed edges into closed loops. Every node must have as many
 * incoming as outgoing edges, or the boundary is open and the trim fails.
 * Where loops touch at one node, the walk takes the leftmost turn, which
 * keeps the region on its left a simple loop.
 */
export function traceLoops(
  edges: readonly (readonly [number, number])[],
  uv: (node: number) => Uv,
  where: (node: number) => TrimVec,
): number[][] {
  const out = new Map<number, number[]>();
  const balance = new Map<number, number>();
  edges.forEach(([a, b], i) => {
    if (!out.has(a)) out.set(a, []);
    out.get(a)!.push(i);
    balance.set(a, (balance.get(a) ?? 0) + 1);
    balance.set(b, (balance.get(b) ?? 0) - 1);
  });
  const open = [...balance].filter(([, n]) => n !== 0);
  if (open.length)
    throw new TrimError(
      TrimFailure.OpenBoundary,
      `Cut boundary is open at ${open.length} points: ` +
        open
          .slice(0, 12)
          .map(
            ([node, n]) =>
              fmt(where(node)) + (n > 0 ? ' (edge leaves)' : ' (edge ends)'),
          )
          .join('; ') +
        '. The print has an unclosed seam where it meets the plane.',
    );
  const used = new Uint8Array(edges.length);
  const loops: number[][] = [];
  for (let i = 0; i < edges.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const start = edges[i][0];
    const loop = [start];
    let prev = start,
      cur = edges[i][1];
    while (cur !== start) {
      loop.push(cur);
      const options = out.get(cur)!.filter((k) => !used[k]);
      let best = options[0];
      if (options.length > 1) {
        const [px, py] = uv(prev),
          [cx, cy] = uv(cur);
        const ix = cx - px,
          iy = cy - py;
        let bestTurn = -Infinity;
        for (const k of options) {
          const [nx, ny] = uv(edges[k][1]);
          const ox = nx - cx,
            oy = ny - cy;
          const turn = Math.atan2(ix * oy - iy * ox, ix * ox + iy * oy);
          if (turn > bestTurn) {
            bestTurn = turn;
            best = k;
          }
        }
      }
      used[best] = 1;
      prev = cur;
      cur = edges[best][1];
    }
    loops.push(loop);
  }
  return loops;
}

export interface ICapBuild {
  /** Node triples, each counter-clockwise about the plane normal. */
  readonly triangles: readonly number[];
  readonly caps: readonly ITrimCap[];
  /** Zero-area triangles, kept because the surface needs their edges. */
  readonly thin: number;
  /** Loops with zero area, left unfilled. */
  readonly flat: number;
}

/**
 * Fill loops on the plane. Counter-clockwise loops are outlines, clockwise
 * loops are holes and belong to the smallest outline that contains them. A
 * hole outside every outline means the kept surface faces the wrong way.
 */
export function capLoops(
  loops: readonly (readonly number[])[],
  uv: (node: number) => Uv,
  xyz: (node: number) => TrimVec,
): ICapBuild {
  const areas = loops.map((l) => loopArea(l, uv));
  const outlines = loops.flatMap((_, i) => (areas[i] > 0 ? [i] : []));
  const holes = new Map<number, number[]>(outlines.map((i) => [i, []]));
  loops.forEach((loop, i) => {
    if (areas[i] >= 0) return;
    let parent = -1;
    for (const o of outlines)
      if (
        inside(uv(loop[0]), loops[o], uv) &&
        (parent < 0 || areas[o] < areas[parent])
      )
        parent = o;
    if (parent < 0)
      throw new TrimError(
        TrimFailure.Inverted,
        'Cut loop at ' +
          fmt(xyz(loop[0])) +
          ' winds as a hole with no outline around it. The plane normal must point toward the part removed.',
      );
    holes.get(parent)!.push(i);
  });
  const triangles: number[] = [];
  const caps: ITrimCap[] = [];
  let thin = 0;
  const twice = ([a, b, c]: readonly number[]) => {
    const [ax, ay] = uv(a),
      [bx, by] = uv(b),
      [cx, cy] = uv(c);
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  };
  for (const o of outlines) {
    const node = new Map<Vector2, number>();
    const shape = (loop: readonly number[]) =>
      loop.map((n) => {
        const v = new Vector2(...uv(n));
        node.set(v, n);
        return v;
      });
    const members = [loops[o], ...holes.get(o)!.map((h) => loops[h])];
    const [contour, ...inner] = members.map(shape);
    const faces = ShapeUtils.triangulateShape(contour, inner);
    const flat = contour.concat(...inner).map((v) => node.get(v)!);
    const tris = faces.map(([i, j, k]) => [flat[i], flat[j], flat[k]]);
    // Earcut gives every face one orientation; make it face the normal.
    if (tris.reduce((s, t) => s + twice(t), 0) < 0)
      for (const t of tris) [t[1], t[2]] = [t[2], t[1]];
    for (const loop of members) restoreSkipped(loop, tris, xyz);
    let area = 0;
    const centre = [0, 0, 0];
    for (const t of tris) {
      const w = twice(t) / 2;
      if (w === 0) thin++;
      area += w;
      const [pa, pb, pc] = t.map(xyz);
      for (let d = 0; d < 3; d++)
        centre[d] += (w * (pa[d] + pb[d] + pc[d])) / 3;
      triangles.push(...t);
    }
    const lo = [Infinity, Infinity, Infinity],
      hi = [-Infinity, -Infinity, -Infinity];
    const ulo = [Infinity, Infinity],
      uhi = [-Infinity, -Infinity];
    for (const n of loops[o]) {
      const p = xyz(n),
        q = uv(n);
      for (let d = 0; d < 3; d++) {
        lo[d] = Math.min(lo[d], p[d]);
        hi[d] = Math.max(hi[d], p[d]);
      }
      for (let d = 0; d < 2; d++) {
        ulo[d] = Math.min(ulo[d], q[d]);
        uhi[d] = Math.max(uhi[d], q[d]);
      }
    }
    caps.push({
      loops: members.length,
      vertices: flat.length,
      triangles: tris.length,
      area,
      centre: centre.map((v) =>
        area > 0 ? v / area : 0,
      ) as unknown as TrimVec,
      size: [uhi[0] - ulo[0], uhi[1] - ulo[1]],
      lo: lo as unknown as TrimVec,
      hi: hi as unknown as TrimVec,
    });
  }
  const flat = areas.filter((a) => a === 0).length;
  return { triangles, caps, thin, flat };
}

/**
 * Earcut drops collinear and repeated outline points. The kept wall still
 * ends at them, so a cap edge that skips them would leave a crack. Split the
 * cap triangle on the skipping edge into a fan through every skipped point,
 * and check that every loop edge now belongs to a cap triangle.
 */
function restoreSkipped(
  loop: readonly number[],
  tris: number[][],
  where: (node: number) => TrimVec,
) {
  const owner = new Map<string, number>();
  const used = new Set<number>();
  const index = (t: number) => {
    const [a, b, c] = tris[t];
    owner.set(a + '>' + b, t);
    owner.set(b + '>' + c, t);
    owner.set(c + '>' + a, t);
    used.add(a).add(b).add(c);
  };
  tris.forEach((_, t) => index(t));
  const lost = (a: number) =>
    new TrimError(
      TrimFailure.OpenBoundary,
      'Cap triangulation lost the boundary at ' + fmt(where(a)),
    );
  const n = loop.length;
  const start = loop.findIndex((v) => used.has(v));
  if (start < 0) throw lost(loop[0]);
  for (let step = 0; step < n; ) {
    const i = (start + step) % n;
    let j = 1;
    while (!used.has(loop[(i + j) % n])) j++;
    const a = loop[i],
      c = loop[(i + j) % n];
    const t = owner.get(a + '>' + c);
    if (t === undefined) throw lost(a);
    if (j > 1) {
      const tri = tris[t];
      const at = tri.findIndex((v, k) => v === a && tri[(k + 1) % 3] === c);
      const x = tri[(at + 2) % 3];
      const chain = [a];
      for (let k = 1; k < j; k++) chain.push(loop[(i + k) % n]);
      chain.push(c);
      owner.delete(a + '>' + c);
      tris[t] = [chain[0], chain[1], x];
      index(t);
      for (let k = 1; k + 1 < chain.length; k++) {
        tris.push([chain[k], chain[k + 1], x]);
        index(tris.length - 1);
      }
    }
    step += j;
  }
}
