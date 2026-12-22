/**
 * How much of a cut a cap leaves open. Judged by the finished cap: a traced
 * loop can still get no cap, because it runs the wrong way round or crosses
 * another loop.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { Uv2 } from './planarClip';

type Edge = readonly [number, number];

/** Below any detail of a print, above the last digits that a repair moves. */
const SAME_LINE = 1e-4;

interface IRun {
  readonly from: Uv2;
  readonly to: Uv2;
  readonly length: number;
  readonly cap: boolean;
  /** Copies that run this way, beyond those that run back. */
  readonly copies: number;
  /** The other side has the same edge, equally often. */
  readonly matched: boolean;
}

/** Directed edges that no opposite edge cancels, with their surplus. */
function netEdges(edges: readonly Edge[]): Map<string, [Edge, number]> {
  const count = new Map<string, number>();
  for (const [a, b] of edges)
    count.set(`${a}>${b}`, (count.get(`${a}>${b}`) ?? 0) + 1);
  const net = new Map<string, [Edge, number]>();
  for (const edge of edges) {
    const [a, b] = edge;
    const key = `${a}>${b}`;
    const copies = count.get(key)! - (count.get(`${b}>${a}`) ?? 0);
    if (a !== b && copies > 0) net.set(key, [edge, copies]);
  }
  return net;
}

/** Most pairs of edges lie far apart, and this is the cheapest way to tell. */
const apart = (a: IRun, b: IRun, k: 0 | 1): boolean =>
  Math.min(a.from[k], a.to[k]) > Math.max(b.from[k], b.to[k]) + SAME_LINE ||
  Math.min(b.from[k], b.to[k]) > Math.max(a.from[k], a.to[k]) + SAME_LINE;

/** Where `run` starts and ends along `base`, negative copies when it runs the
 * other way, or nothing when the two do not lie on one line. */
function along(base: IRun, run: IRun) {
  if (apart(base, run, 0) || apart(base, run, 1)) return;
  const at = (line: IRun, p: Uv2) => {
    const x = (line.to[0] - line.from[0]) / line.length;
    const y = (line.to[1] - line.from[1]) / line.length;
    const [dx, dy] = [p[0] - line.from[0], p[1] - line.from[1]];
    return { on: dx * x + dy * y, aside: Math.abs(dx * y - dy * x) };
  };
  // A short edge says too little about the direction of a long one.
  const [long, short] = base.length < run.length ? [run, base] : [base, run];
  if (at(long, short.from).aside > SAME_LINE) return;
  if (at(long, short.to).aside > SAME_LINE) return;
  const [from, to] = [at(base, run.from).on, at(base, run.to).on];
  const [start, end] = from < to ? [from, to] : [to, from];
  if (end <= 0 || start >= base.length) return;
  return {
    start,
    end,
    cap: run.cap,
    copies: Math.sign(to - from) * run.copies,
  };
}

/** Length of outline without a cap, plus cap border away from any outline.
 * Compared stretch by stretch: a cap drops points on a straight line, a repair
 * shifts points by one rounding step, and a cap can close part of an edge.
 * Copies count once, so doubled skin weighs the same whether or not a cap
 * fills each of its layers. */
export function uncappedLength(
  outline: readonly Edge[],
  cap: readonly (readonly [number, number, number])[],
  uv: (node: number) => Uv2,
): number {
  const wanted = netEdges(outline);
  const border = netEdges(
    cap.flatMap(([a, b, c]): Edge[] => [
      [a, b],
      [b, c],
      [c, a],
    ]),
  );
  const runs = [wanted, border].flatMap((edges, side) =>
    [...edges].map(([key, [[a, b], copies]]): IRun => {
      const [from, to] = [uv(a), uv(b)];
      const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const matched = (side ? wanted : border).get(key)?.[1] === copies;
      return { from, to, length, cap: side === 1, copies, matched };
    }),
  );
  const solid = runs.filter(({ length }) => length > 0);
  const single = solid.filter(({ matched }) => !matched);
  let open = 0;
  for (const run of solid) {
    if (run.matched && !single.some((other) => along(run, other))) continue;
    const beside = solid.flatMap((other) => along(run, other) ?? []);
    const stops = beside
      .flatMap(({ start, end }) => [start, end])
      .concat(0, run.length)
      .filter((x) => x >= 0 && x <= run.length)
      .sort((a, b) => a - b);
    for (let i = 1; i < stops.length; i++) {
      if (stops[i] - stops[i - 1] <= SAME_LINE) continue;
      const middle = (stops[i - 1] + stops[i]) / 2;
      const here = beside.filter((b) => b.start <= middle && middle <= b.end);
      const [skin, lid] = [false, true].map((side) =>
        Math.sign(
          here.reduce((n, b) => (b.cap === side ? n + b.copies : n), 0),
        ),
      );
      // Every edge along this stretch comes by here once.
      const share = (stops[i] - stops[i - 1]) / Math.max(1, here.length);
      open += Math.abs(skin - lid) * share;
    }
  }
  return open;
}
