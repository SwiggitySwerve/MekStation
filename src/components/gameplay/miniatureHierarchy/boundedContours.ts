/**
 * Repair the outline of a cut without filling source openings. Boxed cuts
 * always use it. A plain plane uses it only when its own outline stays open.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from './frames';

import { pointKey, type SplitEdge } from './clipEdgeSplits';
import {
  liveEdges,
  loopArea,
  pointInLoop,
  traceLoops,
  type Uv2,
} from './planarClip';

type Edge = readonly [number, number];

/** Original source edge, ordered by increasing signed distance to the plane. */
export interface IContourSpan {
  readonly pa: FrameVec3;
  readonly pb: FrameVec3;
  readonly da: number;
  readonly db: number;
}
type Spans = readonly (IContourSpan | undefined)[];

/** Adjacent float32 values in every differing component. No world-unit
 * tolerance is used to bridge close features of the original sculpt. */
function adjacent(
  a: FrameVec3,
  b: FrameVec3,
  values: Float32Array,
  bits: Uint32Array,
): boolean {
  let changed = false;
  for (let i = 0; i < 3; i++) {
    if (a[i] === b[i]) continue;
    if (a[i] < 0 !== b[i] < 0) return false;
    values[0] = a[i];
    values[1] = b[i];
    if (Math.abs(bits[0] - bits[1]) !== 1) return false;
    changed = true;
  }
  return changed;
}

/** A differently subdivided edge can disagree by several local float
 * steps near a zero coordinate. Require the same line over the entire
 * overlap, accounting for one rounded coordinate from each source edge.
 * Equally divided, parallel panels are not evidence of a subdivision. */
function sharedSpan(
  p: FrameVec3,
  q: FrameVec3,
  a?: IContourSpan,
  b?: IContourSpan,
): boolean {
  if (!a || !b) return false;
  const magnitude = Math.max(
    Math.abs(p[0]),
    Math.abs(p[1]),
    Math.abs(p[2]),
    Math.abs(q[0]),
    Math.abs(q[1]),
    Math.abs(q[2]),
  );
  if (!magnitude) return false;
  const step = 2 ** (Math.floor(Math.log2(magnitude)) - 23);
  if (p.some((x, k) => Math.abs(x - q[k]) > step)) return false;
  const lo = Math.max(a.da, b.da),
    hi = Math.min(a.db, b.db);
  if (
    hi - lo <= 2 * step ||
    Math.max(Math.abs(a.da - b.da), Math.abs(a.db - b.db)) <= 2 * step
  )
    return false;
  const at = (edge: IContourSpan, k: number, d: number) =>
    edge.pa[k] +
    ((edge.pb[k] - edge.pa[k]) * (d - edge.da)) / (edge.db - edge.da);
  return [lo, hi].every((d) =>
    p.every((_, k) => Math.abs(at(a, k, d) - at(b, k, d)) <= 2 * step),
  );
}

function alignEdges(
  edges: readonly Edge[],
  points: readonly FrameVec3[],
  snaps: Map<string, FrameVec3>,
  spans: Spans,
): readonly Edge[] {
  const balance = new Int32Array(points.length);
  // Multiple copies of one edge still have just one neighbor. Never
  // move a junction, or pair a single open end with a doubled layer.
  const neighbor = new Int32Array(points.length).fill(-1);
  const remember = (from: number, to: number) => {
    if (neighbor[from] === -1) neighbor[from] = to;
    else if (neighbor[from] !== to) neighbor[from] = -2;
  };
  for (const [a, b] of edges) {
    balance[a]++;
    balance[b]--;
    remember(a, b);
    remember(b, a);
  }
  const ends: number[] = [];
  for (let i = 0; i < neighbor.length; i++) if (neighbor[i] >= 0) ends.push(i);
  if (ends.length < 2) return edges;
  const values = new Float32Array(2);
  const bits = new Uint32Array(values.buffer);
  const pairs = new Map<number, number>();
  for (const a of ends) {
    let match = -1;
    for (const b of ends) {
      if (
        balance[a] !== -balance[b] ||
        (!adjacent(points[a], points[b], values, bits) &&
          !sharedSpan(points[a], points[b], spans[a], spans[b]))
      )
        continue;
      if (match >= 0) {
        match = -1;
        break;
      }
      match = b;
    }
    if (match >= 0) pairs.set(a, match);
  }
  const replace = new Map<number, number>();
  for (const [a, b] of pairs) {
    if (a > b && pairs.get(b) === a) {
      replace.set(a, b);
      snaps.set(pointKey(...points[a]), points[b]);
    }
  }
  if (!replace.size) return edges;
  return liveEdges(
    edges.map(([a, b]) => [replace.get(a) ?? a, replace.get(b) ?? b]),
    { preserveMultiplicity: true },
  ).edges;
}

/** A rim can double back over a differently subdivided copy of itself.
 * Split the longer of the two coincident edges at the peer endpoint.
 * The retraced length then cancels and contributes no cap area. */
function splitRetracedEdges(
  loop: number[],
  points: readonly FrameVec3[],
  split: SplitEdge,
) {
  let i = 0,
    visited = 0;
  while (loop.length >= 3 && visited < loop.length) {
    const n = loop.length;
    const a = points[loop[(i + n - 1) % n]],
      b = points[loop[i]],
      c = points[loop[(i + 1) % n]];
    const axis = a[0] !== b[0] ? 0 : a[1] !== b[1] ? 1 : 2;
    const ab = a[axis] - b[axis],
      cb = c[axis] - b[axis];
    // Exact collinearity in all three coordinates. Even a narrow wedge
    // is a real part of the artist's contour and must survive.
    if (
      ab * cb > 0 &&
      a.every((x, k) => (x - b[k]) * cb === (c[k] - b[k]) * ab)
    ) {
      if (Math.abs(ab) > Math.abs(cb)) split(a, b, c);
      else split(b, c, a);
      loop.splice(i, 1);
      i = (i + loop.length - 1) % loop.length;
      visited = 0;
    } else {
      i = (i + 1) % n;
      visited++;
    }
  }
  if (loop.length < 3) loop.length = 0;
}

export function boundedContours(
  edges: readonly Edge[],
  points: readonly FrameVec3[],
  uv: (node: number) => Uv2,
  snaps: Map<string, FrameVec3>,
  spans: Spans,
  onContourSplit?: SplitEdge,
): number[][] {
  let remaining = alignEdges(edges, points, snaps, spans);
  const loops: number[][] = [];
  // A walk can encounter a nested cycle before it returns to its start.
  // Consume only edges of completed cycles, then resume from the remainder.
  while (remaining.length >= 3) {
    const found = traceLoops(remaining, uv, { strict: false });
    if (!found.length) break;
    loops.push(...found);
    if (found.reduce((n, l) => n + l.length, 0) === remaining.length) break;
    const used = new Map<string, number>();
    for (const loop of found) {
      for (let i = 0; i < loop.length; i++) {
        const key = loop[i] + '>' + loop[(i + 1) % loop.length];
        used.set(key, (used.get(key) ?? 0) + 1);
      }
    }
    remaining = remaining.filter(([a, b]) => {
      const key = a + '>' + b;
      const count = used.get(key) ?? 0;
      if (!count) return true;
      used.set(key, count - 1);
      return false;
    });
  }
  if (onContourSplit)
    for (const loop of loops) splitRetracedEdges(loop, points, onContourSplit);
  // Use the actual common vertex as the bridge to a touching recess.
  // A second bridge across its lip could cover part of the opening.
  if (loops.length > 1) {
    const counts = new Uint32Array(points.length);
    for (const loop of loops) for (const n of loop) counts[n]++;
    for (const hole of loops) {
      if (loopArea(hole, uv) >= 0) continue;
      const i = hole.findIndex((n) => counts[n] === 2);
      if (i < 0) continue;
      const outer = loops.find(
        (l) =>
          l !== hole &&
          l.includes(hole[i]) &&
          loopArea(l, uv) > 0 &&
          hole.every((n) => n === hole[i] || pointInLoop(uv(n), l, uv)),
      );
      if (!outer) {
        // Leave containment decisions to the triangulator using a probe
        // away from any junction. A boundary point alone is ambiguous.
        const probe = hole.findIndex((n) => counts[n] === 1);
        if (probe > 0) hole.push(...hole.splice(0, probe));
        continue;
      }
      outer.splice(
        outer.indexOf(hole[i]),
        0,
        ...hole.slice(i),
        ...hole.slice(0, i),
      );
      hole.length = 0;
    }
  }
  return loops.filter((l) => l.length);
}
