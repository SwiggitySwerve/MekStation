/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { BodyRegion } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { profileCells } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { isPodProfile } from '@/components/gameplay/miniatureHierarchy/podProfile';

const stock = 'missile.srm.s1.r2';
const alternate = 'streak.srm.s1.r2';
const three = 'missile.mml.s1.r3';
const profile = {
  outline: [
    [-2, -1],
    [2, -1],
    [2, 1],
    [-2, 1],
  ],
  wells: [
    { x: -1, z: 0, radius: 0.5 },
    { x: 1, z: 0, radius: 0.5 },
  ],
} as const;

it('stores only the affected cells of the appropriate style, including non-stock grids', () => {
  const guarded = {
    ...profile,
    boreLimits: [
      { styles: [stock], depths: [0.025, null] },
      { styles: [three], depths: [null, null, 0.117] },
    ],
  } as const;
  expect(isPodProfile(guarded)).toBe(true);
  for (const style of [stock, alternate, three] as const) {
    const original = profileCells(profile, style, BodyRegion.Torso);
    const fitted = profileCells(guarded, style, BodyRegion.Torso);
    expect(fitted.map((w) => w.maxBoreDepth)).toEqual(
      style === stock
        ? [0.025, undefined]
        : style === three
          ? [undefined, undefined, 0.117]
          : [undefined, undefined],
    );
    expect(fitted.map(({ x, z, radius }) => ({ x, z, radius }))).toEqual(
      original,
    );
    expect(original.every((w) => w.maxBoreDepth === undefined)).toBe(true);
  }
});

it('rejects malformed, ambiguous, empty and non-launcher recess limits at the profile boundary', () => {
  const group = { styles: [stock, alternate], depths: [null, 0.1] };
  expect(isPodProfile({ ...profile, boreLimits: [group] })).toBe(true);
  for (const boreLimits of [
    null,
    {},
    [],
    [null],
    [group, group],
    [{ ...group, styles: [stock, stock] }],
    [{ ...group, styles: [] }],
    [{ ...group, styles: 'unsupported' }],
    [{ ...group, styles: ['laser.s1'] }],
    [{ ...group, styles: [stock, three] }],
    [{ ...group, depths: null }],
    [{ ...group, depths: [null, null] }],
    ...[0, -1, NaN, Infinity, '1', undefined].map((bad) => [
      { ...group, depths: [bad, 0.1] },
    ]),
  ])
    expect(isPodProfile({ ...profile, boreLimits })).toBe(false);
  expect(isPodProfile({ outline: profile.outline, boreLimits: [group] })).toBe(
    false,
  );
  expect(
    isPodProfile({ ...profile, boreSlope: [0.2, 0], boreLimits: [group] }),
  ).toBe(false);
});
