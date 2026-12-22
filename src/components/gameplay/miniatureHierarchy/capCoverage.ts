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

/** Directed edges that no opposite edge cancels, each listed once. */
function netEdges(edges: readonly Edge[]): Map<string, Edge> {
  const count = new Map<string, number>();
  for (const [a, b] of edges)
    count.set(`${a}>${b}`, (count.get(`${a}>${b}`) ?? 0) + 1);
  const net = new Map<string, Edge>();
  for (const edge of edges) {
    const [a, b] = edge;
    const key = `${a}>${b}`;
    if (a !== b && count.get(key)! > (count.get(`${b}>${a}`) ?? 0))
      net.set(key, edge);
  }
  return net;
}

/** Whether some outline point has no partner to continue from. */
export function hasLooseEnds(outline: readonly Edge[]): boolean {
  const balance = new Map<number, number>();
  for (const [a, b] of outline) {
    balance.set(a, (balance.get(a) ?? 0) + 1);
    balance.set(b, (balance.get(b) ?? 0) - 1);
  }
  return [...balance.values()].some((n) => n !== 0);
}

/** Length of outline without a cap, plus cap border away from any outline.
 * Copies of one edge count once, so doubled skin weighs the same whether or
 * not a cap fills each of its layers. */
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
  const segments = (edges: Map<string, Edge>, other: Map<string, Edge>) =>
    [...edges]
      .filter(([key]) => !other.has(key))
      .map(([, [a, b]]) => {
        const [from, to] = [uv(a), uv(b)];
        const along = [to[0] - from[0], to[1] - from[1]];
        return { from, along, length: Math.hypot(...along) };
      })
      .filter(({ length }) => length > 0);
  const open = segments(wanted, border);
  const loose = segments(border, wanted);
  type Segment = (typeof open)[number];
  // A cap drops points on a straight line, and a repair shifts points by one
  // rounding step. Such an edge still runs along its partner.
  const follows = (s: Segment, t: Segment) => {
    if (s.along[0] * t.along[0] + s.along[1] * t.along[1] <= 0) return false;
    const x = s.from[0] + s.along[0] / 2 - t.from[0];
    const y = s.from[1] + s.along[1] / 2 - t.from[1];
    const at = (x * t.along[0] + y * t.along[1]) / t.length;
    const aside = (x * t.along[1] - y * t.along[0]) / t.length;
    return (
      Math.abs(aside) <= SAME_LINE &&
      at >= -SAME_LINE &&
      at <= t.length + SAME_LINE
    );
  };
  const left = (from: readonly Segment[], to: readonly Segment[]) =>
    from
      .filter((s) => !to.some((t) => follows(s, t)))
      .reduce((sum, s) => sum + s.length, 0);
  return left(open, loose) + left(loose, open);
}
