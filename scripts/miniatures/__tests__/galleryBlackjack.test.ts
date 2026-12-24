import {
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import {
  pinBlackjackShoulders,
  pinBlackjackTorsos,
} from '../gallery/blackjack';

const cut = (
  section: S,
  x: number,
  extra: Partial<ISectionCut> = {},
): ISectionCut => ({
  section,
  group: G.Upper,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [x, 0, 0], normal: [Math.sign(x), 0, 0] },
  ...extra,
});

const planes = (cuts: readonly ISectionCut[]) =>
  cuts.map((c) => [c.section, c.plane.point[0], c.mode]);

// The planes the planner chooses for prints with and without chest guns.
it.each([
  ['blackjack-bj-4', -6.55, 6.28],
  ['blackjack-bj-5', -3.55, 3.58],
  ['blackjack-bj-2', -3.06, 3.16],
])('cuts both side torsos of %s at the chest joint', (id, left, right) => {
  const arm = cut(S.RIGHT_UPPER_ARM, 9.21);
  const pinned = pinBlackjackTorsos(id, [
    cut(S.LEFT_TORSO, left),
    cut(S.RIGHT_TORSO, right),
    arm,
  ]);
  expect(planes(pinned)).toEqual([
    [S.LEFT_TORSO, -3.16, SectionCutMode.CLIP_AND_CAP],
    [S.RIGHT_TORSO, 3.16, SectionCutMode.CLIP_AND_CAP],
    [S.RIGHT_UPPER_ARM, 9.21, SectionCutMode.CLIP_AND_CAP],
  ]);
  expect(pinned[2]).toBe(arm);
});

it('drops the waist floor from a side cut and keeps a later extra plate', () => {
  const floored = cut(S.LEFT_TORSO, -3.55, {
    bounds: { lo: [-16, -9, 28.8], hi: [16, 9, 48] },
    clipBounds: true,
  });
  const plate = cut(S.LEFT_TORSO, -5, {
    bounds: { lo: [-9, -5, 30], hi: [-5, 5, 40] },
  });
  const [side, extra] = pinBlackjackTorsos('blackjack-bj-5', [floored, plate]);
  expect(side).toEqual(cut(S.LEFT_TORSO, -3.16));
  expect(extra).toBe(plate);
});

it('moves along the ledge when the first position leaves a seam open', () => {
  const sides = [cut(S.LEFT_TORSO, -6.28), cut(S.RIGHT_TORSO, 6.28)];
  const open = (x: number) => (c: ISectionCut) =>
    Math.abs(c.plane.point[0]) !== x;
  const at = (closes: (c: ISectionCut) => boolean) =>
    pinBlackjackTorsos('blackjack-bj-5', sides, closes).map(
      (c) => c.plane.point[0],
    );
  expect(at(open(3.16))).toEqual([-3.22, 3.22]);
  // Nothing closes: keep the preferred position for the verifier to report.
  expect(at(() => false)).toEqual([-3.16, 3.16]);
});

it.each(['blackjack-bj2-oa', 'blackjack-omni-kit-a', 'hunchback-hbk-4g'])(
  'leaves %s alone',
  (id) => {
    const other = [cut(S.LEFT_TORSO, -6.28), cut(S.RIGHT_UPPER_ARM, 9.21)];
    expect(pinBlackjackTorsos(id, other)).toBe(other);
    expect(pinBlackjackShoulders(id, other)).toBe(other);
  },
);

it('takes each whole arm off outside the shoulder housing', () => {
  const pinned = pinBlackjackShoulders('blackjack-bj-1', [
    cut(S.LEFT_UPPER_ARM, -9.21),
    cut(S.RIGHT_UPPER_ARM, 9.21),
    cut(S.RIGHT_FOREARM, 9.21, {
      bounds: { lo: [9.21, -9, 0], hi: [16, 9, 45] },
    }),
  ]);
  expect(planes(pinned)).toEqual([
    [S.LEFT_UPPER_ARM, -10.06, SectionCutMode.REMOVE_SHELLS],
    [S.RIGHT_UPPER_ARM, 10.06, SectionCutMode.REMOVE_SHELLS],
    [S.RIGHT_FOREARM, 9.21, SectionCutMode.CLIP_AND_CAP],
  ]);
  expect(pinned[2].bounds).toEqual({ lo: [10.06, -9, 0], hi: [16, 9, 45] });
});
