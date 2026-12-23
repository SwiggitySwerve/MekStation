/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { Uv2 } from '../planarClip';

import { uncappedLength } from '../capCoverage';

// A 4 x 4 square, a 1 x 1 square inside it, and a few extra points.
const points: readonly Uv2[] = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
  [1, 1],
  [1, 2],
  [2, 2],
  [2, 1],
  [2, 0],
  [2 + 2 ** -20, 2 ** -20],
  [2, 0.001],
  [2, 4],
  [0, -4],
];
const uv = (n: number) => points[n];
type Edge = readonly [number, number];
const ring = (...nodes: number[]) =>
  nodes.map((n, i): Edge => [n, nodes[(i + 1) % nodes.length]]);
const square = ring(0, 1, 2, 3);
const filled = [
  [0, 1, 2],
  [0, 2, 3],
] as const;

it('finds nothing open where the cap meets the whole outline', () => {
  expect(uncappedLength(square, filled, uv)).toBe(0);
});

it('counts an outline without a cap by its length', () => {
  expect(uncappedLength(square, [], uv)).toBe(16);
  expect(uncappedLength(square, [filled[0]], uv)).toBeCloseTo(
    8 + Math.hypot(4, 4),
  );
});

it('counts a closed loop that got no cap', () => {
  // The inner ring runs clockwise, and the cap ignores it.
  const outline = [...square, ...ring(4, 5, 6, 7)];
  expect(uncappedLength(outline, filled, uv)).toBe(4);
});

it('counts cap border that lies away from the outline', () => {
  expect(uncappedLength(square, [...filled, [4, 7, 6]], uv)).toBeCloseTo(
    2 + Math.SQRT2,
  );
});

it('accepts a cap that drops a point on a straight edge', () => {
  expect(uncappedLength(ring(0, 8, 1, 2, 3), filled, uv)).toBe(0);
});

it('accepts a point moved by one rounding step, but not by a visible one', () => {
  const cap = (n: number) =>
    [
      [0, n, 3],
      [n, 1, 2],
      [n, 2, 3],
    ] as const;
  const outline = ring(0, 8, 1, 2, 3);
  expect(uncappedLength(outline, cap(9), uv)).toBe(0);
  expect(uncappedLength(outline, cap(10), uv)).toBeGreaterThan(7.9);
});

it('asks for a cap on each layer of doubled skin, and counts its length once', () => {
  const doubled = [...square, ...square];
  expect(uncappedLength(doubled, [], uv)).toBe(16);
  expect(uncappedLength(doubled, filled, uv)).toBe(16);
  expect(uncappedLength(doubled, [...filled, ...filled], uv)).toBe(0);
});

it('ignores outline that doubles back on itself', () => {
  expect(uncappedLength([...square, [0, 4], [4, 0]], filled, uv)).toBe(0);
  // Out in one edge, and back in two.
  const spur: readonly Edge[] = [
    [0, 2],
    [2, 6],
    [6, 0],
  ];
  expect(uncappedLength([...square, ...spur], filled, uv)).toBe(0);
});

it('counts an edge that both sides have, but not equally often', () => {
  // Two skins run along the bottom and one returns in two pieces. The cap
  // fills one of the two and the return, so the second skin stays open.
  const upper = ring(0, 1, 2);
  const lower = ring(1, 8, 0, 12);
  const cap = [
    [0, 1, 2],
    [1, 8, 12],
    [8, 0, 12],
  ] as const;
  expect(uncappedLength([...upper, ...lower], cap, uv)).toBe(0);
  const outline = [...upper, ...upper, ...lower];
  expect(uncappedLength(outline, cap, uv)).toBeCloseTo(8 + Math.hypot(4, 4));
});

it('adds up an opening however finely its return is divided', () => {
  const pieces = 80;
  const line = (n: number): Uv2 => [(0.006 * n) / pieces, 0];
  const back = Array.from({ length: pieces }, (_, i): Edge => [i + 1, i]);
  const whole: Edge = [0, pieces];
  expect(uncappedLength([whole, ...back], [], line)).toBe(0);
  expect(uncappedLength([whole, whole, ...back], [], line)).toBeCloseTo(0.006);
});

it('leaves out what was open before the cut', () => {
  const hole = ring(4, 5, 6, 7);
  const outline = [...square, ...hole];
  expect(uncappedLength(outline, filled, uv, hole)).toBe(0);
  expect(uncappedLength(outline, [], uv, hole)).toBe(16);
  // The same edges open the other way round, or once more, are new.
  const turned = hole.map(([a, b]): Edge => [b, a]);
  expect(uncappedLength(outline, filled, uv, turned)).toBe(4);
  expect(uncappedLength([...outline, ...hole], filled, uv, hole)).toBe(4);
});

it('counts the part of an edge that a smaller cap leaves open', () => {
  // The cap fills only the left half: 2 + 4 + 2 stay open, and its own right
  // border of 4 meets no outline.
  const half = [
    [0, 8, 11],
    [0, 11, 3],
  ] as const;
  expect(uncappedLength(square, half, uv)).toBeCloseTo(12);
});
