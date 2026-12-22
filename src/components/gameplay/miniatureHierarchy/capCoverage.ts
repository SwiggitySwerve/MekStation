/**
 * How much of a cut stays open under its cap. Judged by the finished cap: a
 * traced loop can still get no cap, because it runs the wrong way round or
 * crosses another loop.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { Uv2 } from './planarClip';

type Edge = readonly [number, number];
type Triangle = readonly [number, number, number];

/** Below any detail of a print, above the last digits that a repair moves. */
export const SAME_LINE = 1e-4;
/** Below any distance between two separate points of a print. */
const ROUNDING = 1e-5;

interface IRun {
  readonly from: Uv2;
  readonly to: Uv2;
  readonly length: number;
  /** Copies that run this way, beyond those that run back. */
  readonly copies: number;
}

/** Directed edges that no opposite edge cancels, with their surplus. */
export function netEdges(edges: readonly Edge[]): [Edge, number][] {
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
  return [...net.values()];
}

const borderOf = ([a, b, c]: Triangle): Edge[] => [
  [a, b],
  [b, c],
  [c, a],
];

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
  return { start, end, copies: Math.sign(to - from) * run.copies };
}

/** Length along which the outline and the border of its cap do not cancel.
 * Compared stretch by stretch: a cap drops points on a straight line, a repair
 * shifts points by one rounding step, and a cap can close part of an edge.
 * Doubled skin needs a cap for each layer, and an open stretch counts once
 * however many layers it leaves open. What was open `before` the cut does not
 * count, so a repair cannot make up for a new opening by closing an old one. */
export function uncappedLength(
  outline: readonly Edge[],
  cap: readonly Triangle[],
  uv: (node: number) => Uv2,
  before: readonly Edge[] = [],
): number {
  const border = cap.flatMap(borderOf).map(([a, b]): Edge => [b, a]);
  const [had, has] = [before, [...outline, ...border]].map((edges) =>
    netEdges(edges)
      .map(([[a, b], copies]): IRun => {
        const [from, to] = [uv(a), uv(b)];
        const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
        return { from, to, length, copies };
      })
      .filter(({ length }) => length > 0),
  );
  let total = 0;
  for (const run of has) {
    const beside = has.flatMap((other) => along(run, other) ?? []);
    const earlier = had.flatMap((other) => along(run, other) ?? []);
    const stops = [...beside, ...earlier]
      .flatMap(({ start, end }) => [start, end])
      .concat(0, run.length)
      .filter((x) => x >= 0 && x <= run.length)
      .sort((a, b) => a - b);
    let [bare, share] = [0, 0];
    const finish = () => {
      if (bare > SAME_LINE) total += share;
      [bare, share] = [0, 0];
    };
    for (let i = 1; i < stops.length; i++) {
      const step = stops[i] - stops[i - 1];
      // Two edges that meet here both end here, give or take a rounding step.
      if (step < ROUNDING) continue;
      const middle = (stops[i - 1] + stops[i]) / 2;
      const over = (all: typeof beside) =>
        all.filter(({ start, end }) => start <= middle && middle <= end);
      const copies = (all: typeof beside) =>
        over(all).reduce((n, b) => n + b.copies, 0);
      if (copies(beside) > Math.max(0, copies(earlier))) {
        bare += step;
        // Every edge that is open this way, and long enough to count, comes by
        // this stretch once.
        const sharing = over(beside).filter(
          (b) => b.copies > 0 && b.end - b.start > SAME_LINE,
        );
        share += step / Math.max(1, sharing.length);
      } else finish();
    }
    finish();
  }
  return total;
}
