/**
 * `jumpLegMpCost` is the one owner of a Jump leg's price: the hex distance
 * between its anchors (MegaMek 48fcb2f64 `MoveStep.java:3293`, `mp = 1`, and
 * `MoveStep.java:3382-3384`, jumping adds nothing). `routeLeg` charges a Jump
 * leg exactly that.
 */

import { describe, expect, it } from '@jest/globals';

import type { IHexCoordinate } from '@/types/gameplay';

import { jumpLegMpCost } from '../intentRouting';

const ORIGIN: IHexCoordinate = { q: 0, r: 0 };

describe('jumpLegMpCost', () => {
  it('is the hex distance between the anchors', () => {
    expect(jumpLegMpCost({ q: -3, r: -2 }, { q: -2, r: -4 })).toBe(2);
    expect(jumpLegMpCost({ q: 0, r: 0 }, { q: 2, r: -2 })).toBe(2);
    expect(jumpLegMpCost({ q: -1, r: 1 }, { q: -3, r: -2 })).toBe(5);
    expect(jumpLegMpCost(ORIGIN, ORIGIN)).toBe(0);
  });
});
