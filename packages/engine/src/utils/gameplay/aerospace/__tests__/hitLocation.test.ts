/** Where a hit strikes an aircraft (MegaMek 48fcb2f64, Aero.java:1337-1469). */
import {
  aerospaceArcForRoll,
  determineAerospaceHitLocation,
} from '../hitLocation';
import { AerospaceAttackDirection } from '../state';

const { FRONT, SIDE_LEFT, SIDE_RIGHT, REAR } = AerospaceAttackDirection;

const dice =
  (...faces: number[]) =>
  () =>
    faces.shift()!;

it.each([
  // roll, front, left, right, rear
  [2, 'Nose', 'Nose', 'Nose', 'Aft'],
  [3, 'Nose', 'LeftWing', 'RightWing', 'Aft'],
  [4, 'RightWing', 'Nose', 'Nose', 'RightWing'],
  [5, 'RightWing', 'Nose', 'Nose', 'RightWing'],
  [6, 'Nose', 'LeftWing', 'RightWing', 'Aft'],
  [7, 'Nose', 'LeftWing', 'RightWing', 'Aft'],
  [8, 'Nose', 'LeftWing', 'RightWing', 'Aft'],
  [9, 'LeftWing', 'Aft', 'Aft', 'LeftWing'],
  [10, 'LeftWing', 'Aft', 'Aft', 'LeftWing'],
  [11, 'Nose', 'LeftWing', 'RightWing', 'Aft'],
  [12, 'Nose', 'Aft', 'Aft', 'Aft'],
])('fighter, roll %i: %s, %s, %s, %s', (total, ...arcs) => {
  expect(
    [FRONT, SIDE_LEFT, SIDE_RIGHT, REAR].map((direction) =>
      aerospaceArcForRoll(direction, total),
    ),
  ).toEqual(arcs);
});

it('strikes the sides of a small craft by its own chart', () => {
  // SmallCraft.java:528-552: 9 on the left is the side, not the tail.
  expect(aerospaceArcForRoll(SIDE_LEFT, 9, true)).toBe('LeftSide');
  expect(aerospaceArcForRoll(SIDE_LEFT, 9)).toBe('Aft');
});

it.each([
  [1, FRONT, 'Nose'],
  [4, SIDE_LEFT, 'LeftSide'],
  [6, REAR, 'Aft'],
])('a spheroid in the air turns on a %i', (turned, direction, arc) => {
  expect(
    determineAerospaceHitLocation(SIDE_LEFT, {
      isSmallCraft: true,
      isSpheroid: true,
      diceRoller: dice(3, 4, turned),
    }),
  ).toMatchObject({ direction, arc });
});
