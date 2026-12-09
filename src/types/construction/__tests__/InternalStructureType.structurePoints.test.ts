import {
  getStructurePoints,
  STRUCTURE_POINTS_TABLE,
} from '@/types/construction/InternalStructureType';

import { MechLocation } from '../CriticalSlotAllocation';

// MegaMek 48fcb2f64 Mek.autoSetInternal (Mek.java:3202-3330): H, CT, side torso, arm, leg.
const MEGAMEK_AUTO_SET_INTERNAL: Readonly<
  Record<number, readonly [number, number, number, number, number]>
> = {
  10: [3, 4, 3, 1, 2],
  15: [3, 5, 4, 2, 3],
  20: [3, 6, 5, 3, 4],
  25: [3, 8, 6, 4, 6],
  30: [3, 10, 7, 5, 7],
  35: [3, 11, 8, 6, 8],
  40: [3, 12, 10, 6, 10],
  45: [3, 14, 11, 7, 11],
  50: [3, 16, 12, 8, 12],
  55: [3, 18, 13, 9, 13],
  60: [3, 20, 14, 10, 14],
  65: [3, 21, 15, 10, 15],
  70: [3, 22, 15, 11, 15],
  75: [3, 23, 16, 12, 16],
  80: [3, 25, 17, 13, 17],
  85: [3, 27, 18, 14, 18],
  90: [3, 29, 19, 15, 19],
  95: [3, 30, 20, 16, 20],
  100: [3, 31, 21, 17, 21],
  105: [4, 32, 22, 17, 22],
  110: [4, 33, 23, 18, 23],
  115: [4, 35, 24, 19, 24],
  120: [4, 36, 25, 20, 25],
  125: [4, 38, 26, 21, 26],
  130: [4, 39, 27, 21, 27],
  135: [4, 41, 28, 22, 28],
  140: [4, 42, 29, 23, 29],
  145: [4, 44, 31, 24, 31],
  150: [4, 45, 32, 25, 32],
  155: [4, 47, 33, 26, 33],
  160: [4, 48, 34, 26, 34],
  165: [4, 50, 35, 27, 35],
  170: [4, 51, 36, 28, 36],
  175: [4, 53, 37, 29, 37],
  180: [4, 54, 38, 30, 38],
  185: [4, 56, 39, 31, 39],
  190: [4, 57, 40, 31, 40],
  195: [4, 59, 41, 32, 41],
  200: [4, 60, 42, 33, 42],
};

describe('STRUCTURE_POINTS_TABLE', () => {
  it('matches every MegaMek autoSetInternal row', () => {
    const table = Object.fromEntries(
      Object.entries(STRUCTURE_POINTS_TABLE).map(([tonnage, row]) => [
        tonnage,
        [row.head, row.centerTorso, row.sideTorso, row.arm, row.leg],
      ]),
    );
    expect(table).toEqual(MEGAMEK_AUTO_SET_INTERNAL);
  });
});

describe('getStructurePoints', () => {
  it.each([
    [MechLocation.FRONT_LEFT_LEG, 17],
    [MechLocation.FRONT_RIGHT_LEG, 17],
    [MechLocation.REAR_LEFT_LEG, 17],
    [MechLocation.CENTER_LEG, 17],
    [MechLocation.LEFT_ARM, 13],
    [MechLocation.CENTER_TORSO, 25],
    [MechLocation.LEFT_TORSO, 17],
  ])('gives %s of an 80 t Mek %i points', (location, points) => {
    expect(getStructurePoints(80, location)).toBe(points);
  });
});
