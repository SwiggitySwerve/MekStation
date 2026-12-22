/**
 * The gap check that the damage tests rely on, on meshes small enough to read.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { newGaps } from './headLoss.test-support';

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
  const gaps = newGaps(mesh(skin(1)), mesh(skin(1), skin(2)), G.Upper);
  expect(onAxis(gaps)).toHaveLength(1);
});
