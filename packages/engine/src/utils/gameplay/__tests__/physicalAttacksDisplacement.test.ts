import { describe, it, expect } from '@jest/globals';

import { Facing, type IHexCoordinate } from '@/types/gameplay';
import { createHexGrid, placeUnit } from '@/utils/gameplay/hexGrid';
import {
  BATTLEMECH_MAX_DISPLACEMENT_ELEVATION_CHANGE,
  computeMissedChargeDisplacement,
  isValidDisplacement,
  translateHex,
} from '@/utils/gameplay/physicalAttacks/displacement';

import { setHex } from '../movement/__tests__/reachable.test-helpers';

describe('physicalAttacks/displacement', () => {
  describe('translateHex', () => {
    it('returns the neighboring hex for each facing', () => {
      const origin: IHexCoordinate = { q: 0, r: 0 };
      const north = translateHex(origin, Facing.North);
      const south = translateHex(origin, Facing.South);
      // North + South should be opposite — verify they negate component-wise
      // using arithmetic comparison (avoids -0 vs 0 strict-equality issue).
      expect(north.q + south.q).toBe(0);
      expect(north.r + south.r).toBe(0);
    });
  });

  describe('isValidDisplacement', () => {
    it.each([
      ['unit-b', false],
      ['unit-a', true],
    ])(
      'treats an occupied hex as open only to its occupant (excluding %s)',
      (excludeUnitId, expected) => {
        const grid = placeUnit(
          createHexGrid({ radius: 2 }),
          { q: 0, r: 0 },
          'unit-a',
        );
        expect(
          isValidDisplacement(grid, { q: 0, r: 0 }, { excludeUnitId }),
        ).toBe(expected);
      },
    );

    it('rejects BattleMech displacement climbs above the source-backed elevation cap', () => {
      const source: IHexCoordinate = { q: 0, r: 0 };
      const destination: IHexCoordinate = { q: 1, r: 0 };
      const grid = setHex(
        createHexGrid({ radius: 2 }),
        destination,
        'clear',
        BATTLEMECH_MAX_DISPLACEMENT_ELEVATION_CHANGE + 1,
      );

      expect(
        isValidDisplacement(grid, destination, {
          excludeUnitId: 'unit-a',
          source,
          maxElevationChange: BATTLEMECH_MAX_DISPLACEMENT_ELEVATION_CHANGE,
        }),
      ).toBe(false);
    });
  });

  describe('computeMissedChargeDisplacement', () => {
    it('picks one of the two side hexes 60° off the charge direction', () => {
      const grid = createHexGrid({ radius: 3 });
      const source: IHexCoordinate = { q: 0, r: 0 };
      // Deterministic d6: always returns 1 (picks the "left" side on tie).
      const fixedD6 = () => 1;
      const dest = computeMissedChargeDisplacement(
        grid,
        'attacker',
        source,
        Facing.North,
        fixedD6,
      );
      // Side hex should be at (facing+5)%6 or (facing+1)%6 from source.
      const left = translateHex(source, ((Facing.North + 5) % 6) as Facing);
      const right = translateHex(source, ((Facing.North + 1) % 6) as Facing);
      const isLeft = dest.q === left.q && dest.r === left.r;
      const isRight = dest.q === right.q && dest.r === right.r;
      expect(isLeft || isRight).toBe(true);
    });

    it('returns source hex when both side hexes are off-map', () => {
      const grid = createHexGrid({ radius: 0 });
      // Single-hex grid: only (0,0) exists. All neighbors off-map.
      const source: IHexCoordinate = { q: 0, r: 0 };
      const dest = computeMissedChargeDisplacement(
        grid,
        'attacker',
        source,
        Facing.North,
        () => 1,
      );
      expect(dest).toEqual(source);
    });

    it.each([
      ['prefers', BATTLEMECH_MAX_DISPLACEMENT_ELEVATION_CHANGE, 1],
      ['skips', BATTLEMECH_MAX_DISPLACEMENT_ELEVATION_CHANGE + 1, 5],
    ])('%s a right side hex raised %i levels', (_verb, elevation, turn) => {
      const source: IHexCoordinate = { q: 0, r: 0 };
      const rightHex = translateHex(source, ((Facing.North + 1) % 6) as Facing);

      const dest = computeMissedChargeDisplacement(
        setHex(createHexGrid({ radius: 3 }), rightHex, 'clear', elevation),
        'attacker',
        source,
        Facing.North,
        // The heights differ, so there is no tie to roll.
        () => {
          throw new Error('unexpected die roll');
        },
      );
      expect(dest).toEqual(
        translateHex(source, ((Facing.North + turn) % 6) as Facing),
      );
    });
  });
});
