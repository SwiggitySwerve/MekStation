/**
 * Pure, browser-safe (zero Node, zero Three.js) planar frame, boundary-edge
 * cancellation, loop tracing, and 2D ear-clipping cap triangulation.
 * Shared by runtime artist-mesh segmentation and offline trim capping.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IContourOptions } from './clipEdgeSplits';

import { cross, type FrameVec3 } from './frames';

export { liveEdges, type ILiveEdges } from './clipEdgeSplits';

export interface IPlaneFrame {
  readonly origin: FrameVec3;
  readonly normal: FrameVec3;
  readonly u: FrameVec3;
  readonly v: FrameVec3;
}

export type Uv2 = readonly [number, number];

function normalize3(v: FrameVec3): FrameVec3 {
  const len = Math.hypot(v[0], v[1], v[2]);
  if (!(len > 0) || !Number.isFinite(len)) {
    throw new Error('Cannot normalize zero or non-finite vector');
  }
  return [v[0] / len, v[1] / len, v[2] / len];
}

/** Right-handed frame on the plane: `u × v = normal`. */
export function planeFrame(point: FrameVec3, normal: FrameVec3): IPlaneFrame {
  const length = Math.hypot(normal[0], normal[1], normal[2]);
  if (!(length > 0) || !Number.isFinite(length)) {
    throw new Error('Cut plane needs a non-zero normal');
  }
  if (!point.every(Number.isFinite)) {
    throw new Error('Cut plane point must be finite');
  }
  const n = normalize3(normal);
  let k = 0;
  for (const a of [1, 2]) if (Math.abs(n[a]) < Math.abs(n[k])) k = a;
  const u = normalize3([
    (k === 0 ? 1 : 0) - n[k] * n[0],
    (k === 1 ? 1 : 0) - n[k] * n[1],
    (k === 2 ? 1 : 0) - n[k] * n[2],
  ]);
  return {
    origin: [point[0], point[1], point[2]],
    normal: n,
    u,
    v: cross(n, u),
  };
}

/** A point in the coordinates of the plane frame. */
export function planeUv({ origin, u, v }: IPlaneFrame, p: FrameVec3): Uv2 {
  const [x, y, z] = [p[0] - origin[0], p[1] - origin[1], p[2] - origin[2]];
  return [x * u[0] + y * u[1] + z * u[2], x * v[0] + y * v[1] + z * v[2]];
}

/** Signed area in the plane frame: positive is CCW about the normal. */
export function loopArea(
  loop: readonly number[],
  uv: (n: number) => Uv2,
): number {
  let s = 0;
  for (let i = 0; i < loop.length; i++) {
    const [ax, ay] = uv(loop[i]);
    const [bx, by] = uv(loop[(i + 1) % loop.length]);
    s += ax * by - bx * ay;
  }
  return s / 2;
}

/** Traces directed edges into closed vertex loops. When `strict` is false,
 * open branches are peeled and discarded cleanly instead of throwing. */
export function traceLoops(
  edges: readonly (readonly [number, number])[],
  uv: (n: number) => Uv2,
  options?: { readonly strict?: boolean },
): number[][] {
  const strict = options?.strict ?? false;
  if (edges.length === 0) return [];

  if (strict) {
    const balance = new Map<number, number>();
    for (const [a, b] of edges) {
      balance.set(a, (balance.get(a) ?? 0) + 1);
      balance.set(b, (balance.get(b) ?? 0) - 1);
    }
    const open = [...balance].filter(([, n]) => n !== 0);
    if (open.length > 0) {
      throw new Error(`Cut boundary is open at ${open.length} points`);
    }
  }

  const active = new Uint8Array(edges.length).fill(1);
  if (!strict) {
    const inDeg = new Map<number, number>();
    const outDeg = new Map<number, number>();
    for (const [a, b] of edges) {
      outDeg.set(a, (outDeg.get(a) ?? 0) + 1);
      inDeg.set(b, (inDeg.get(b) ?? 0) + 1);
    }
    let changed = true;
    while (changed) {
      changed = false;
      for (let i = 0; i < edges.length; i++) {
        if (!active[i]) continue;
        const [a, b] = edges[i];
        if ((inDeg.get(a) ?? 0) === 0 || (outDeg.get(b) ?? 0) === 0) {
          active[i] = 0;
          outDeg.set(a, (outDeg.get(a) ?? 1) - 1);
          inDeg.set(b, (inDeg.get(b) ?? 1) - 1);
          changed = true;
        }
      }
    }
  }

  const out = new Map<number, number[]>();
  for (let i = 0; i < edges.length; i++) {
    if (!active[i]) continue;
    const a = edges[i][0];
    const list = out.get(a);
    if (list) list.push(i);
    else out.set(a, [i]);
  }

  const used = new Uint8Array(edges.length);
  const loops: number[][] = [];
  for (let i = 0; i < edges.length; i++) {
    if (!active[i] || used[i]) continue;
    used[i] = 1;
    const start = edges[i][0];
    const walk = [start];
    const seenAt = new Map<number, number>([[start, 0]]);
    let prev = start;
    let cur = edges[i][1];

    while (true) {
      const idx = seenAt.get(cur);
      if (idx !== undefined) {
        const cycle = walk.slice(idx);
        if (cycle.length >= 3) loops.push(cycle);
        break;
      }
      seenAt.set(cur, walk.length);
      walk.push(cur);
      const nextEdges = out.get(cur)?.filter((k) => !used[k]) ?? [];
      if (nextEdges.length === 0) break;

      let best = nextEdges[0];
      if (nextEdges.length > 1) {
        const [px, py] = uv(prev);
        const [cx, cy] = uv(cur);
        const ix = cx - px;
        const iy = cy - py;
        let bestTurn = -Infinity;
        for (const k of nextEdges) {
          const [nx, ny] = uv(edges[k][1]);
          const turn = Math.atan2(
            ix * (ny - cy) - iy * (nx - cx),
            ix * (nx - cx) + iy * (ny - cy),
          );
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
  }
  return loops;
}

const cross2d = (a: Uv2, b: Uv2, c: Uv2) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

const abs = Math.abs;

const sameUv = (a: Uv2, b: Uv2) =>
  abs(a[0] - b[0]) <= 1e-10 && abs(a[1] - b[1]) <= 1e-10;

const pointInTri = (p: Uv2, a: Uv2, b: Uv2, c: Uv2) =>
  cross2d(a, b, p) >= -1e-10 &&
  cross2d(b, c, p) >= -1e-10 &&
  cross2d(c, a, p) >= -1e-10;

export function pointInLoop(
  p: Uv2,
  loop: readonly number[],
  uv: (n: number) => Uv2,
): boolean {
  let hit = false;
  for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
    const [xi, yi] = uv(loop[i]);
    const [xj, yj] = uv(loop[j]);
    if (
      yi > p[1] !== yj > p[1] &&
      p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi
    ) {
      hit = !hit;
    }
  }
  return hit;
}

function bridgeHole(
  outer: readonly number[],
  hole: readonly number[],
  uv: (n: number) => Uv2,
): number[] {
  let maxIdx = 0;
  for (let i = 1; i < hole.length; i++) {
    if (uv(hole[i])[0] > uv(hole[maxIdx])[0]) maxIdx = i;
  }
  const mPt = uv(hole[maxIdx]);
  const n = outer.length;
  let bestT = Infinity;
  let hitEdge = -1;
  let hitPt: Uv2 = mPt;

  for (let i = 0; i < n; i++) {
    const a = uv(outer[i]);
    const b = uv(outer[(i + 1) % n]);
    if (a[1] >= b[1] || mPt[1] < a[1] || mPt[1] > b[1]) continue;
    const ix = a[0] + ((mPt[1] - a[1]) / (b[1] - a[1])) * (b[0] - a[0]);
    const t = ix - mPt[0];
    if (t >= -1e-10 && t < bestT) {
      bestT = t;
      hitEdge = i;
      hitPt = [ix, mPt[1]];
    }
  }

  let bridgeIdx = 0;
  if (hitEdge >= 0) {
    const i1 = (hitEdge + 1) % n;
    bridgeIdx = uv(outer[hitEdge])[0] >= uv(outer[i1])[0] ? hitEdge : i1;
    const pPt = uv(outer[bridgeIdx]);
    const ccw = cross2d(mPt, hitPt, pPt) >= 0;
    const [triB, triC] = ccw ? [hitPt, pPt] : [pPt, hitPt];
    let bestAngle = Infinity;
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const curr = uv(outer[i]);
      const pPrev = uv(outer[(i - 1 + n) % n]);
      const pNext = uv(outer[(i + 1) % n]);
      if (i === bridgeIdx || cross2d(pPrev, curr, pNext) >= 0) continue;
      if (
        sameUv(curr, mPt) ||
        sameUv(curr, pPt) ||
        !pointInTri(curr, mPt, triB, triC)
      )
        continue;
      const dx = curr[0] - mPt[0];
      const dy = curr[1] - mPt[1];
      const angle = Math.abs(Math.atan2(dy, dx));
      const dist = Math.hypot(dx, dy);
      if (
        angle < bestAngle - 1e-10 ||
        (Math.abs(angle - bestAngle) <= 1e-10 && dist < bestDist)
      ) {
        bestAngle = angle;
        bestDist = dist;
        bridgeIdx = i;
      }
    }
  } else {
    let bestDist = Infinity;
    for (let i = 0; i < n; i++) {
      const p = uv(outer[i]);
      const d = Math.hypot(p[0] - mPt[0], p[1] - mPt[1]);
      if (d < bestDist) {
        bestDist = d;
        bridgeIdx = i;
      }
    }
  }

  return [
    ...outer.slice(0, bridgeIdx + 1),
    ...hole.map((_, i) => hole[(maxIdx + i) % hole.length]),
    hole[maxIdx],
    outer[bridgeIdx],
    ...outer.slice(bridgeIdx + 1),
  ];
}

/** What is known of a corner while both its neighbours stay the same. */
const UNKNOWN = -1,
  FLAT = -2;

function earClipSimple(
  polygon: readonly number[],
  uv: (n: number) => Uv2,
): (readonly [number, number, number])[] {
  const ids = polygon.filter((id, i) => i === 0 || polygon[i - 1] !== id);
  if (ids.length > 1 && ids[0] === ids[ids.length - 1]) ids.pop();
  if (ids.length < 3) return [];

  // The corners left, by their place in `ids`. A bridge repeats an id.
  const points = ids.map(uv);
  const poly = ids.map((_, i) => i);
  /** UNKNOWN, FLAT, or a corner that lies in this one's triangle. */
  const state = new Int32Array(ids.length).fill(UNKNOWN);
  const gone = new Uint8Array(ids.length);

  const around = (i: number) =>
    [
      poly[(i - 1 + poly.length) % poly.length],
      poly[i],
      poly[(i + 1) % poly.length],
    ] as const;
  const triangle = (i: number) => {
    const [prev, curr, next] = around(i);
    return [ids[prev], ids[curr], ids[next]] as const;
  };
  const cornerArea = (i: number) => {
    const [prev, curr, next] = around(i);
    return cross2d(points[prev], points[curr], points[next]);
  };
  const remove = (i: number) => {
    const [prev, curr, next] = around(i);
    state[prev] = state[next] = UNKNOWN;
    gone[curr] = 1;
    poly.splice(i, 1);
  };
  /** Whether the corner can be cut off. A corner found inside its triangle
   * keeps it from that until either of them changes. */
  const isEar = (i: number) => {
    const known = state[poly[i]];
    if (known === FLAT || (known >= 0 && !gone[known])) return false;
    const [prev, curr, next] = around(i);
    const a = points[prev],
      b = points[curr],
      c = points[next];
    if (cross2d(a, b, c) <= 1e-12) {
      state[curr] = FLAT;
      return false;
    }
    for (const q of poly) {
      const id = ids[q];
      if (id === ids[prev] || id === ids[curr] || id === ids[next]) continue;
      const p = points[q];
      if (
        pointInTri(p, a, b, c) &&
        !sameUv(p, a) &&
        !sameUv(p, b) &&
        !sameUv(p, c)
      ) {
        state[curr] = q;
        return false;
      }
    }
    return true;
  };

  const tris: (readonly [number, number, number])[] = [];
  let guard = poly.length * poly.length + 8;

  while (poly.length > 3 && guard-- > 0) {
    const ear = poly.findIndex((_, i) => isEar(i));
    if (ear >= 0) {
      tris.push(triangle(ear));
      remove(ear);
      continue;
    }

    const colIdx = poly.findIndex((_, i) => abs(cornerArea(i)) <= 1e-10);
    if (colIdx >= 0) {
      remove(colIdx);
      continue;
    }

    let bestIdx = -1;
    let bestArea = 0;
    for (let i = 0; i < poly.length; i++) {
      const a2 = cornerArea(i);
      if (a2 > bestArea) {
        bestArea = a2;
        bestIdx = i;
      }
    }
    if (bestIdx < 0) break;
    tris.push(triangle(bestIdx));
    remove(bestIdx);
  }

  if (poly.length === 3 && cornerArea(1) > 1e-12) tris.push(triangle(1));
  return tris;
}

function sameRing(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const start = b.indexOf(a[0]);
  return start >= 0 && a.every((v, i) => v === b[(start + i) % b.length]);
}

/** Ear-clipping triangulation of 2D simple polygons (with optional clockwise
 * holes), returning CCW triples of vertex IDs from the supplied loops. */
export function capLoops2D(
  loops: readonly (readonly number[])[],
  uv: (n: number) => Uv2,
  options?: IContourOptions,
): readonly (readonly [number, number, number])[] {
  if (loops.length === 0) return [];
  const areas = loops.map((l) => (l.length >= 3 ? loopArea(l, uv) : 0));
  const outlines: number[] = [];
  const holesByOutline = new Map<number, number[]>();

  for (let i = 0; i < loops.length; i++) {
    if (areas[i] > 1e-10) {
      outlines.push(i);
      holesByOutline.set(i, []);
    }
  }
  for (let i = 0; i < loops.length; i++) {
    if (areas[i] >= -1e-10) continue;
    let parent = -1;
    const probe = uv(loops[i][0]);
    for (const o of outlines) {
      // A through-hole can occur once on each of two overlapping layers.
      // Assign each identical ring to its own enclosing outline.
      if (
        options?.preserveMultiplicity &&
        holesByOutline.get(o)!.some((h) => sameRing(loops[h], loops[i]))
      )
        continue;
      if (
        pointInLoop(probe, loops[o], uv) &&
        (parent < 0 || areas[o] < areas[parent])
      ) {
        parent = o;
      }
    }
    if (parent >= 0) holesByOutline.get(parent)!.push(i);
  }

  const out: (readonly [number, number, number])[] = [];
  for (const o of outlines) {
    let polygon = [...loops[o]];
    const holes = (holesByOutline.get(o) ?? []).slice().sort((ha, hb) => {
      const maxA = Math.max(...loops[ha].map((id) => uv(id)[0]));
      const maxB = Math.max(...loops[hb].map((id) => uv(id)[0]));
      return maxB - maxA;
    });
    for (const h of holes) polygon = bridgeHole(polygon, loops[h], uv);
    out.push(...earClipSimple(polygon, uv));
  }
  return out;
}
