/**
 * The gap check that the damage tests rely on, on meshes small enough to read.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { gapLengths, newGaps } from './headLoss.test-support';

type P = readonly [number, number, number];
const A: P = [0, 0, 0];
const MIDDLE: P = [1, 0, 0];
const B: P = [2, 0, 0];

/** Each triangle owns one edge under test. Its other edges are gaps as well,
 * so the tests look only at edges along the x axis. */
function mesh(...triangles: (readonly [P, P, P])[]): IMiniatureSurface[] {
  const positions = new Float32Array(triangles.flat(2));
  return [
    {
      group: G.Upper,
      material: M.Armor,
      positions,
      normals: positions.map(() => 0),
      indices: Uint32Array.from({ length: triangles.length * 3 }, (_, i) => i),
    },
  ];
}
const onAxis = (gaps: readonly string[]) =>
  gaps.filter((gap) =>
    gap.split('|').every((p) => /,0\.0000,0\.0000$/.test(p)),
  );
const skin = (y: number): readonly [P, P, P] => [A, B, [1, y, 0]];
/** The same skin in two pieces, so that its rims end elsewhere. */
const halves: readonly (readonly [P, P, P])[] = [
  [A, MIDDLE, [0.5, 2, 0]],
  [MIDDLE, B, [1.5, 2, 0]],
];
const whole: readonly [P, P, P] = [B, A, [1, 0, 1]];
const split: readonly (readonly [P, P, P])[] = [
  [B, MIDDLE, [1.5, 0, 1]],
  [MIDDLE, A, [0.5, 0, 1]],
];

it('finds a rim that nothing closes', () => {
  expect(onAxis(newGaps([], mesh(skin(1)), G.Upper))).toHaveLength(1);
});

it.each([
  ['in one piece', [whole]],
  ['in two pieces', split],
] as const)('accepts one skin closed %s', (_, back) => {
  expect(onAxis(newGaps([], mesh(skin(1), ...back), G.Upper))).toEqual([]);
});

it.each([
  ['in one piece', [whole]],
  ['in two pieces', split],
] as const)('finds two skins that share one return %s', (_, back) => {
  const doubled = mesh(skin(1), skin(2), ...back);
  expect(onAxis(newGaps([], doubled, G.Upper))).not.toEqual([]);
});

it('finds two skins that share one return when all are divided differently', () => {
  const third: P = [0.5, 0, 0];
  const back: readonly (readonly [P, P, P])[] = [
    [B, third, [1.5, 0, 1]],
    [third, A, [0.2, 0, 1]],
  ];
  const doubled = mesh(skin(1), ...halves, ...back);
  expect(onAxis(newGaps([], doubled, G.Upper))).not.toEqual([]);
});

it('finds every rim of a lone triangle, whatever its slope', () => {
  // Rounding can place the end of such an edge just past its own length.
  const lone = mesh([A, [1, 6, 0], [2, 16, 0]]);
  expect(newGaps([], lone, G.Upper)).toHaveLength(3);
});

it('finds an unchanged rim whose differently divided return is gone', () => {
  const before = mesh(skin(1), ...split);
  expect(onAxis(newGaps(before, mesh(skin(1)), G.Upper))).toHaveLength(1);
});

it('measures only the open part of a rim', () => {
  const half = gapLengths([], mesh(skin(1), split[1]), G.Upper);
  const [gap] = onAxis([...half.keys()]);
  expect(half.get(gap)).toBeCloseTo(1);
  const both = gapLengths([], mesh(skin(1)), G.Upper);
  expect(both.get(gap)).toBeCloseTo(2);
});

it('adds up the open parts of one rim', () => {
  const inner: readonly [P, P, P] = [
    [1.5, 0, 0],
    [0.5, 0, 0],
    [1, 0, 1],
  ];
  const ends = gapLengths([], mesh(skin(1), inner), G.Upper);
  const [gap] = onAxis([...ends.keys()]);
  expect(ends.get(gap)).toBeCloseTo(1);
});

it('finds a short opening whose return is divided', () => {
  const short = (y: number, ...xs: readonly number[]) =>
    mesh(
      ...xs.slice(1).map((x, i): readonly [P, P, P] => [
        [xs[i], 0, 0],
        [x, 0, 0],
        [x, y, 0],
      ]),
    );
  const skins = [...short(1, 0, 0.006), ...short(2, 0, 0.006)];
  const back = short(-1, 0.006, 0.003, 0);
  const gaps = onAxis(newGaps([], [...skins, ...back], G.Upper));
  expect(gaps).toHaveLength(1);
  // Rims too short to count by themselves take no share of a longer one.
  const pieces = [...short(1, 0, 0.006), ...short(2, 0, 0.003, 0.006)];
  const thirds = short(-1, 0.006, 0.004, 0.002, 0);
  const open = gapLengths([], [...pieces, ...thirds], G.Upper);
  const [gap] = onAxis([...open.keys()]);
  expect(open.get(gap)).toBeCloseTo(0.006, 5);
});

it('counts a stretch once when rims of two skins stay open along it', () => {
  const back: readonly (readonly [P, P, P])[] = [
    [B, [0.7, 0, 0], [1.5, 0, 1]],
    [[0.7, 0, 0], A, [0.2, 0, 1]],
  ];
  const open = gapLengths([], mesh(skin(1), ...halves, ...back), G.Upper);
  const total = onAxis([...open.keys()]).map((gap) => open.get(gap)!);
  expect(total).toHaveLength(3);
  expect(total.reduce((a, b) => a + b, 0)).toBeCloseTo(2);
});

it('accepts two skins that are each closed in two pieces', () => {
  const closed = mesh(skin(1), skin(2), ...split, ...split);
  expect(onAxis(newGaps([], closed, G.Upper))).toEqual([]);
});

it('ignores a rim that was open before, also after a cut shortens it', () => {
  const before = mesh(skin(1));
  expect(onAxis(newGaps(before, before, G.Upper))).toEqual([]);
  const shorter = mesh([A, MIDDLE, [1, 1, 0]]);
  expect(onAxis(newGaps(before, shorter, G.Upper))).toEqual([]);
});

it('finds a second skin left open along a rim that was already open', () => {
  const before = mesh(skin(1));
  const gaps = newGaps(before, mesh(skin(1), skin(2)), G.Upper);
  expect(onAxis(gaps)).toHaveLength(1);
  const divided = newGaps(before, mesh(skin(1), ...halves), G.Upper);
  expect(onAxis(divided)).toHaveLength(2);
});
