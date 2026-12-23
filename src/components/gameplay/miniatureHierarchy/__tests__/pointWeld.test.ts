/**
 * Welding points by their bits must number them exactly as comparing the text
 * of `pointKey` does, on tiny, flat and repeated points and on both zeros.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { liveEdges, pointKey } from '../clipEdgeSplits';
import { edgeKey, PointWeld } from '../pointWeld';
import { numbers } from './awkwardSurfaces';

type Point = readonly [number, number, number];

const next = numbers(11);

/** The text a point had before its bits were compared. */
const text = ([x, y, z]: Point) =>
  `${Math.fround(x) || 0},${Math.fround(y) || 0},${Math.fround(z) || 0}`;

function numberedByText(points: readonly Point[]) {
  const ids = new Map<string, number>();
  return points.map((p) => {
    const key = text(p);
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key);
  });
}

const pool: Point[] = Array.from({ length: 400 }, () => [
  next() * 40 - 20,
  next() * 40 - 20,
  next() * 40 - 20,
]);
const cases: Readonly<Record<string, readonly Point[]>> = {
  'scattered and repeated points': Array.from(
    { length: 3000 },
    () => pool[Math.floor(next() * pool.length)],
  ),
  'points closer than float32 can tell apart': Array.from(
    { length: 500 },
    (_, i): Point => [1 + i * 1e-9, 2 - i * 1e-8, 3],
  ),
  'tiny points': Array.from(
    { length: 500 },
    (): Point => [next() * 1e-38, next() * 1e-44, next() * 1e-46],
  ),
  'a flat grid': Array.from(
    { length: 400 },
    (_, i): Point => [i % 20, Math.floor(i / 20), 5],
  ),
  'both zeros and no number': [
    [0, -0, 0],
    [-0, 0, -0],
    [NaN, 0, 0],
    [-1e-60, 1e-60, 0],
    [0, 0, 1],
    [Infinity, -Infinity, 0],
    [1e300, -1e300, NaN],
  ],
};

describe.each(Object.entries(cases))('%s', (_, points) => {
  it('are numbered as their text is', () => {
    // Start too small, so that the table grows.
    const weld = new PointWeld(1);
    expect(points.map((p) => weld.add(...p))).toEqual(numberedByText(points));
    expect(weld.size).toBe(new Set(points.map(text)).size);
  });

  it('have the same text the first time and again', () => {
    for (const p of [...points, ...points])
      expect(pointKey(...p)).toBe(text(p));
  });
});

it('gives every directed edge a number of its own', () => {
  const powers = Array.from({ length: 26 }, (_, n) => 2 ** n);
  const ids = [0, 3, ...powers, 2 ** 26 - 1];
  const keys = ids.flatMap((a) => ids.map((b) => edgeKey(a, b)));
  expect(new Set(keys).size).toBe(ids.length ** 2);
  expect(keys.every(Number.isSafeInteger)).toBe(true);
});

/** The same rule with a text for each directed edge. */
function liveByText(
  boundary: readonly (readonly [number, number])[],
  preserveMultiplicity: boolean,
) {
  const alive = new Map<string, number[]>();
  const live: (readonly [number, number] | undefined)[] = [];
  let duplicate = 0,
    cancelled = 0;
  for (const [a, b] of boundary) {
    if (a === b) continue;
    const forward = alive.get(`${a}>${b}`);
    if (forward?.length) {
      duplicate++;
      if (!preserveMultiplicity) continue;
    }
    const back = alive.get(`${b}>${a}`);
    if (back?.length) {
      live[back.pop()!] = undefined;
      cancelled++;
      continue;
    }
    alive.set(`${a}>${b}`, [...(forward ?? []), live.length]);
    live.push([a, b]);
  }
  return { edges: live.filter(Boolean), duplicate, cancelled };
}

it.each([true, false])(
  'cancels opposite edges as their text does, keeping repeats: %s',
  (preserveMultiplicity) => {
    const edges = Array.from(
      { length: 2000 },
      () => [Math.floor(next() * 40), Math.floor(next() * 40)] as const,
    );
    const { edges: live, duplicate } = liveEdges(edges, {
      preserveMultiplicity,
    });
    const expected = liveByText(edges, preserveMultiplicity);
    expect(live).toEqual(expected.edges);
    expect(duplicate).toBe(expected.duplicate);
  },
);
