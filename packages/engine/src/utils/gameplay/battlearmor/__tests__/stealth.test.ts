/** What a squad's concealment adds to a shot, against MegaMek's figures. */

import type { BattleArmorStealthKind } from '@/types/gameplay';

import { RangeBracket } from '@/types/gameplay';

import { squadConcealmentModifiers } from '../stealth';

const { Short, Medium, Long, Extreme } = RangeBracket;

/** The summed modifier of a shot at a squad of this kind. */
function total(
  stealthKind: BattleArmorStealthKind,
  {
    range = Short,
    moved = 0,
    camo = false,
    platoon = false,
  }: {
    range?: RangeBracket;
    moved?: number;
    camo?: boolean;
    platoon?: boolean;
  } = {},
): number {
  return squadConcealmentModifiers(
    { stealthKind, hasCamoSystem: camo },
    moved,
    range,
    platoon,
  ).reduce((sum, { value }) => sum + value, 0);
}

it.each<[BattleArmorStealthKind, readonly number[]]>([
  ['none', [0, 0, 0, 0]],
  ['stealth_basic', [0, 1, 2, 2]],
  ['stealth_prototype', [0, 1, 2, 2]],
  ['stealth_standard', [1, 1, 2, 2]],
  ['stealth_improved', [1, 2, 3, 3]],
])('%s goes by range and not by movement', (kind, expected) => {
  for (const moved of [0, 3]) {
    expect(
      [Short, Medium, Long, Extreme].map((range) =>
        total(kind, { range, moved }),
      ),
    ).toEqual(expected);
  }
});

it('mimetic armor and the camo system fade with each hex moved', () => {
  const moves = [0, 1, 2, 3, 4];
  expect(moves.map((moved) => total('mimetic', { moved }))).toEqual([
    3, 2, 1, 0, 0,
  ]);
  expect(moves.map((moved) => total('none', { moved, camo: true }))).toEqual([
    2, 1, 0, 0, 0,
  ]);
});

it('conventional infantry see through stealth armor only', () => {
  expect(total('stealth_improved', { range: Long, platoon: true })).toBe(0);
  expect(total('mimetic', { platoon: true })).toBe(3);
  expect(total('stealth_improved', { camo: true, platoon: true })).toBe(2);
});
