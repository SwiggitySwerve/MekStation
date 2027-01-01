import { Facing } from '@/types/gameplay';
import { hexagonOf } from '@/utils/gameplay/boardShape';
import { getFacingName } from '@/utils/gameplay/unitPosition';

import { edgeName, facingLabel, facingName, homeHeading } from '../projection';
import { tabletopHeadingDegrees } from '../tabletopProjection';

const FACINGS = [0, 1, 2, 3, 4, 5] as const;
const LONG = { radius: 19, halfWidth: 11 };
const WIDE = { radius: 10, halfWidth: 20 };
const namesOn = (size?: typeof LONG | ReturnType<typeof hexagonOf>) =>
  FACINGS.map((f) => facingName(f, size));

it('moves every name of a long map one place clockwise', () => {
  expect(namesOn(LONG)).toEqual([
    'Northeast',
    'Southeast',
    'South',
    'Southwest',
    'Northwest',
    'North',
  ]);
});

it('names the facings of a wide map half a place back, with an east and a west', () => {
  expect(namesOn(WIDE)).toEqual([
    'Northwest',
    'Northeast',
    'East',
    'Southeast',
    'Southwest',
    'West',
  ]);
});

it('names where the piece is drawn to look as the board opens', () => {
  for (const size of [LONG, WIDE, hexagonOf(8)])
    for (const facing of FACINGS) {
      const angle =
        (tabletopHeadingDegrees(facing, homeHeading(size)) * Math.PI) / 180;
      const [up, right] = [Math.cos(angle), Math.sin(angle)];
      const word =
        (Math.abs(up) < 0.1 ? '' : up > 0 ? 'N' : 'S') +
        (Math.abs(right) < 0.1 ? '' : right > 0 ? 'E' : 'W');
      expect(facingLabel(facing, size)).toBe(word);
      const whole = facingName(facing, size);
      expect(whole[0]).toBe(word[0]);
      expect(/east$/i.test(whole)).toBe(word.endsWith('E'));
      expect(/west$/i.test(whole)).toBe(word.endsWith('W'));
    }
});

it('agrees with the edges: a unit that looks at the left edge looks west', () => {
  expect(edgeName('south', LONG)).toBe('west');
  expect(facingName(Facing.South, LONG)).toMatch(/west$/);
  expect(edgeName('north', LONG)).toBe('east');
  expect(facingName(Facing.North, LONG)).toMatch(/east$/);
});

it('keeps the words of a hexagon and an unknown board, and has none for what is no facing', () => {
  for (const size of [hexagonOf(8), undefined])
    expect(namesOn(size)).toEqual(FACINGS.map(getFacingName));
  for (const odd of [6, -1, undefined] as unknown as Facing[]) {
    expect(facingName(odd, LONG)).toBeUndefined();
    expect(facingLabel(odd, LONG)).toBeUndefined();
  }
});
