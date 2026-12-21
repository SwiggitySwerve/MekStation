/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { matchesStockWeapons } from '../gallery/stockWeapons';

const arm = {
  instanceId: 'a',
  location: L.RIGHT_ARM,
  isRearMounted: false,
  style: 'laser.s2',
} as const;
const rear = {
  ...arm,
  instanceId: 'r',
  location: L.CENTER_TORSO,
  isRearMounted: true,
};
const pair = [arm, { ...arm, instanceId: 'b', style: 'ppc.s2' }, rear] as const;
const groups = [
  [L.RIGHT_ARM, ['ppc.s2', 'laser.s2']],
  [L.CENTER_TORSO, ['laser.s2'], true],
] as const;

it('matches the exact weapon multiset by location and facing in any order', () => {
  expect(matchesStockWeapons(pair, groups)).toBe(true);
  expect(matchesStockWeapons(pair.slice().reverse(), groups)).toBe(true);
  expect(
    matchesStockWeapons(
      [arm, { ...arm, instanceId: 'b' }],
      [[L.RIGHT_ARM, ['laser.s2', 'laser.s2']]],
    ),
  ).toBe(true);
});

it('rejects missing, fake, repeated, reversed and wrongly assigned stock', () => {
  expect(
    matchesStockWeapons(
      [{ ...arm, style: 'laser.s2/ppc.s2' as typeof arm.style }, rear],
      groups,
    ),
  ).toBe(false);
  for (const replacement of [
    { ...rear, instanceId: arm.instanceId },
    { ...rear, instanceId: '' },
    { ...rear, instanceId: 5 as unknown as string },
    { ...rear, location: L.LEFT_TORSO },
    { ...rear, isRearMounted: false },
    { ...rear, isRearMounted: undefined },
    { ...rear, style: 'ppc.s2' as const },
  ])
    expect(matchesStockWeapons([arm, pair[1], replacement], groups)).toBe(
      false,
    );
  expect(matchesStockWeapons(pair.slice(1), groups)).toBe(false);
  expect(
    matchesStockWeapons([...pair, { ...rear, instanceId: 'extra' }], groups),
  ).toBe(false);
  expect(
    matchesStockWeapons(
      [arm, rear],
      [
        [L.RIGHT_ARM, ['laser.s2']],
        [L.RIGHT_ARM, ['laser.s2']],
      ],
    ),
  ).toBe(false);
  expect(matchesStockWeapons([], [])).toBe(false);
});
