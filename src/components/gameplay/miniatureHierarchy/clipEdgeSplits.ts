/**
 * Shared contour cancellation and matching splits across adjoining planes.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { FrameVec3 } from './frames';

import { edgeKey, PointWeld } from './pointWeld';

export interface ILiveEdges {
  readonly edges: readonly (readonly [number, number])[];
  readonly duplicate: number;
  readonly cancelled: number;
}

export interface IContourOptions {
  readonly preserveMultiplicity?: boolean;
}

export type SplitEdge = (a: FrameVec3, b: FrameVec3, point: FrameVec3) => void;

export function liveEdges(
  boundary: readonly (readonly [number, number])[],
  options?: IContourOptions,
): ILiveEdges {
  const alive = new Map<number, number[]>();
  let duplicate = 0;
  let cancelled = 0;
  const live: (readonly [number, number] | undefined)[] = [];
  for (const [a, b] of boundary) {
    if (a === b) continue;
    const fwd = edgeKey(a, b);
    const forward = alive.get(fwd);
    if (forward) {
      duplicate++;
      if (!options?.preserveMultiplicity) continue;
    }
    const rev = edgeKey(b, a);
    const back = alive.get(rev);
    if (back) {
      live[back.pop()!] = undefined;
      if (!back.length) alive.delete(rev);
      cancelled++;
      continue;
    }
    if (forward) forward.push(live.length);
    else alive.set(fwd, [live.length]);
    live.push([a, b]);
  }
  return {
    edges: live.filter((e): e is readonly [number, number] => e !== undefined),
    duplicate,
    cancelled,
  };
}

/** Formatting a float is the dear part, so keep each point's text until the
 * body is cut. */
const CACHED_POINTS = 50_000;
let cached = new PointWeld(1024);
let texts: string[] = [];
const fround = Math.fround;

export const pointKey = (x: number, y: number, z: number): string => {
  const id = cached.add(x, y, z);
  let text = texts[id];
  if (text === undefined) {
    text = `${fround(x) || 0},${fround(y) || 0},${fround(z) || 0}`;
    texts.push(text);
    if (texts.length >= CACHED_POINTS) forgetPoints();
  }
  return text;
};

/** Let go of the texts kept so far. */
export function forgetPoints(): void {
  cached = new PointWeld(1024);
  texts = [];
}

export function unitNormal(
  nx: number,
  ny: number,
  nz: number,
  fb: FrameVec3,
): FrameVec3 {
  const len = Math.hypot(nx, ny, nz);
  if (len > 1e-6 && Number.isFinite(len)) return [nx / len, ny / len, nz / len];
  const fl = Math.hypot(fb[0], fb[1], fb[2]);
  return fl > 1e-6 ? [fb[0] / fl, fb[1] / fl, fb[2] / fl] : [0, 0, 1];
}

/** When a later plane divides an edge of an earlier slice, split the
 * corresponding edge on the already retained side to avoid a T-junction.
 * Match only exact float32 edges shared by the two portions of the mesh. */
export function edgeSplits(): {
  record: SplitEdge;
  stitch(s: IMiniatureSurface): IMiniatureSurface;
} {
  const byStart = new Map<string, Map<string, FrameVec3>>();
  const xValues = new Set<number>();
  function record(a: FrameVec3, b: FrameVec3, p: FrameVec3) {
    const k = pointKey(...a),
      l = pointKey(...b),
      m = pointKey(...p);
    if (m === k || m === l) return;
    xValues.add(a[0]);
    xValues.add(b[0]);
    const [from, to] = k < l ? [k, l] : [l, k];
    if (!byStart.has(from)) byStart.set(from, new Map());
    byStart.get(from)!.set(to, p);
  }

  function stitch(s: IMiniatureSurface): IMiniatureSurface {
    if (!byStart.size) return s;
    const pos: number[] = [],
      norm: number[] = [],
      idx: number[] = [];
    const n = s.positions.length / 3;
    const p = (i: number, d: number) =>
      i < n ? s.positions[3 * i + d] : pos[3 * (i - n) + d];
    const normal = (i: number, d: number) =>
      i < n ? s.normals[3 * i + d] : norm[3 * (i - n) + d];
    const key = (i: number) => pointKey(p(i, 0), p(i, 1), p(i, 2));
    const distance = (i: number, q: FrameVec3) =>
      Math.hypot(p(i, 0) - q[0], p(i, 1) - q[1], p(i, 2) - q[2]);

    function divide(a: number, b: number, c: number) {
      for (let e = 0; e < 3; e++) {
        if (xValues.has(p(a, 0)) && xValues.has(p(b, 0))) {
          const k = key(a),
            l = key(b);
          const q = k < l ? byStart.get(k)?.get(l) : byStart.get(l)?.get(k);
          if (q) {
            const da = distance(a, q),
              t = da / (da + distance(b, q));
            const lerp = (d: number) =>
              normal(a, d) * (1 - t) + normal(b, d) * t;
            const v = n + pos.length / 3;
            pos.push(...q);
            norm.push(
              ...unitNormal(lerp(0), lerp(1), lerp(2), [
                normal(a, 0),
                normal(a, 1),
                normal(a, 2),
              ]),
            );
            divide(a, v, c);
            divide(v, b, c);
            return;
          }
        }
        const next = a;
        a = b;
        b = c;
        c = next;
      }
      idx.push(a, b, c);
    }
    for (let i = 0; i < s.indices.length; i += 3)
      divide(s.indices[i], s.indices[i + 1], s.indices[i + 2]);
    if (!pos.length) return s;
    const positions = new Float32Array(s.positions.length + pos.length);
    positions.set(s.positions);
    positions.set(pos, s.positions.length);
    const normals = new Float32Array(positions.length);
    normals.set(s.normals);
    normals.set(norm, s.normals.length);
    return { ...s, positions, normals, indices: new Uint32Array(idx) };
  }
  return { record, stitch };
}
