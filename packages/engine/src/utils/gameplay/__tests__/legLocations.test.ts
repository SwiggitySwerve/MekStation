import { describe, expect, it } from '@jest/globals';

import { getAllLocations } from '../hitLocation';
import { isLegLocation, legLocations } from '../legLocations';

describe("a 'Mech's legs", () => {
  it.each([
    ['two legs', {}, ['left_leg', 'right_leg']],
    ['a tripod', { isTripod: true }, ['left_leg', 'right_leg', 'center_leg']],
    [
      'four legs, the front ones in the arm locations',
      { isQuad: true },
      ['left_leg', 'right_leg', 'left_arm', 'right_arm'],
    ],
  ])('are listed for %s', (_, unit, legs) => {
    expect(legLocations(unit)).toEqual(legs);
    for (const location of getAllLocations())
      expect(isLegLocation(location, unit)).toBe(legs.includes(location));
    expect(isLegLocation('center_leg', unit)).toBe(!('isQuad' in unit));
  });
});
