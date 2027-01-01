import { Facing } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import { edgeName, homeHeading, shownFacing } from '../projection';
import { tabletopHeadingDegrees } from '../tabletopProjection';

const FACINGS = [0, 1, 2, 3, 4, 5] as const;
const LONG = { radius: 19, halfWidth: 11 };
const WIDE = { radius: 10, halfWidth: 20 };

it('moves every name of a long map one place clockwise', () => {
  expect(FACINGS.map((f) => getFacingName(shownFacing(f, LONG)))).toEqual([
    'Northeast',
    'Southeast',
    'South',
    'Southwest',
    'Northwest',
    'North',
  ]);
});

it('names where the piece is drawn to look as the board opens', () => {
  for (const size of [LONG, WIDE, hexagonOf(8)])
    for (const facing of FACINGS)
      // A word stands for the heading it has on a board that is not turned.
      expect(tabletopHeadingDegrees(shownFacing(facing, size), 0)).toBeCloseTo(
        tabletopHeadingDegrees(facing, homeHeading(size)) % 360,
        6,
      );
});

it('agrees with the edges: a unit that looks at the left edge looks west', () => {
  expect(edgeName('south', LONG)).toBe('west');
  expect(getFacingName(shownFacing(Facing.South, LONG))).toMatch(/west$/);
  expect(edgeName('north', LONG)).toBe('east');
  expect(getFacingName(shownFacing(Facing.North, LONG))).toMatch(/east$/);
});

it('keeps the words of a wide map, a hexagon and an unknown board, and what is no facing', () => {
  for (const size of [WIDE, hexagonOf(8), undefined])
    expect(FACINGS.map((f) => shownFacing(f, size))).toEqual(FACINGS);
  for (const odd of [6, -1, 1.5, undefined] as unknown as Facing[])
    expect(shownFacing(odd, LONG)).toBe(odd);
});
