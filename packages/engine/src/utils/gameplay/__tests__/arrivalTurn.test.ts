/** When a force on its way arrives, with speeds read from real designs. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import type { IAdaptedUnit } from '@/engine/types';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';

import {
  arrivalsOfSide,
  arrivalSpeed,
  arrivalTurn,
  arrivalTurnsSchema,
} from '../arrivalTurn';

const speedOf = (file: string) =>
  arrivalSpeed(
    adaptUnitFromData(
      JSON.parse(
        readFileSync(join(process.cwd(), 'public/data/units', file), 'utf8'),
      ),
    ),
  );

it.each([
  ['walking', 'battlemechs/2-star-league/standard/Atlas AS7-D.json', 3],
  // Safe thrust 10.
  ['a fighter, twice as fast', 'aerospace/Sparrowhawk SPR-7D.json', 20],
  ['jumping infantry', 'infantry/jump-platoon-anti-mech-laser.json', 3],
])('%s', (_name, file, speed) => {
  expect(speedOf(file)).toBe(speed);
});

it('adds one for jump jets, doubles a Land-Air ’Mech and no spheroid', () => {
  expect(arrivalSpeed({ walkMP: 4, jumpMP: 4 })).toBe(5);
  expect(
    arrivalSpeed({ walkMP: 5, jumpMP: 5, unitType: 'Land-Air Mech' }),
  ).toBe(12);
  expect(
    arrivalSpeed({
      walkMP: 3,
      jumpMP: 0,
      aerospaceInit: { spheroid: true } as IAdaptedUnit['aerospaceInit'],
    }),
  ).toBe(3);
});

it('brings a group with its slowest unit', () => {
  expect(arrivalTurn([5, 8])).toBe(5);
  expect(arrivalTurn([3])).toBe(8);
  expect(arrivalTurn([5, 8], { sooner: 2 })).toBe(3);
  expect(arrivalTurn([5, 8], { delay: 2 })).toBe(10);
  expect(arrivalTurn([5, 8], { delay: 3, sooner: 4 })).toBe(11);
  expect(arrivalTurn([5], { sooner: 9 })).toBe(0);
  // Nothing divides by an immobile unit.
  expect(arrivalTurn([0])).toBe(25);
});

describe('one side of an encounter', () => {
  const turns = (slots: string[], arrivals: Record<string, number> | null) => {
    const arrivalOf = arrivalsOfSide(slots, arrivals);
    return slots.map((slot) => arrivalOf(slot).arrivesOnTurn);
  };

  it('takes the turns of its own slots', () => {
    expect(turns(['a', 'b'], { b: 5, gone: 3 })).toEqual([undefined, 5]);
    expect(turns(['a', 'b'], null)).toEqual([undefined, undefined]);
  });

  it('starts with its first arrivals when nobody else would be there', () => {
    expect(turns(['a', 'b', 'c'], { a: 4, b: 4, c: 6 })).toEqual([
      undefined,
      undefined,
      6,
    ]);
  });
});

it.each([{ a: 1 }, { a: 2.5 }, { a: 100 }, { a: '5' }])(
  'stores no %j',
  (arrivals) => {
    expect(arrivalTurnsSchema.safeParse(arrivals).success).toBe(false);
  },
);
