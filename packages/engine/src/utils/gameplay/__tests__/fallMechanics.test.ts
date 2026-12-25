import { Facing } from '@/types/gameplay';

import {
  calculateFallDamage,
  fallDamageParts,
  getNewFacingFromFall,
  resolveFall,
  resolveFallPilotDamageAvoidance,
  type FallDirection,
} from '../fallMechanics';
import { splitPhysicalDamageIntoClusters } from '../physicalAttacks/physicalHitTable';

function makeDiceSequence(values: number[]) {
  let i = 0;
  return () => values[i++ % values.length];
}

describe('Fall Mechanics', () => {
  describe('calculateFallDamage', () => {
    it('should calculate 80-ton mech fall from standing (height 0)', () => {
      // round(80/10) * (0+1) = 8 * 1 = 8
      expect(calculateFallDamage(80, 0)).toBe(8);
    });

    it('should calculate 60-ton mech fall from elevation 2', () => {
      // round(60/10) * (2+1) = 6 * 3 = 18
      expect(calculateFallDamage(60, 2)).toBe(18);
    });

    it('should calculate 20-ton mech fall from standing', () => {
      // round(20/10) * (0+1) = 2 * 1 = 2
      expect(calculateFallDamage(20, 0)).toBe(2);
    });

    it('should calculate 100-ton mech fall from elevation 3', () => {
      // round(100/10) * (3+1) = 10 * 4 = 40
      expect(calculateFallDamage(100, 3)).toBe(40);
    });

    it('should handle 75 tons, which rounds up', () => {
      // round(75/10) * (0+1) = 8 * 1 = 8
      expect(calculateFallDamage(75, 0)).toBe(8);
    });

    it('should handle 25-ton mech', () => {
      // round(25/10) * (0+1) = 3 * 1 = 3
      expect(calculateFallDamage(25, 0)).toBe(3);
    });

    it('should default to height 0 when not specified', () => {
      expect(calculateFallDamage(50)).toBe(5);
    });
  });

  describe('splitPhysicalDamageIntoClusters', () => {
    it('should split 8 into [5, 3]', () => {
      expect(splitPhysicalDamageIntoClusters(8)).toEqual([5, 3]);
    });

    it('should split 18 into [5, 5, 5, 3]', () => {
      expect(splitPhysicalDamageIntoClusters(18)).toEqual([5, 5, 5, 3]);
    });

    it('should split 5 into [5]', () => {
      expect(splitPhysicalDamageIntoClusters(5)).toEqual([5]);
    });

    it('should split 10 into [5, 5]', () => {
      expect(splitPhysicalDamageIntoClusters(10)).toEqual([5, 5]);
    });

    it('should split 3 into [3]', () => {
      expect(splitPhysicalDamageIntoClusters(3)).toEqual([3]);
    });

    it('should split 40 into eight 5-pt clusters', () => {
      const clusters = splitPhysicalDamageIntoClusters(40);
      expect(clusters).toEqual([5, 5, 5, 5, 5, 5, 5, 5]);
    });

    it('should handle 0 damage', () => {
      expect(splitPhysicalDamageIntoClusters(0)).toEqual([]);
    });

    it('should handle 1 damage', () => {
      expect(splitPhysicalDamageIntoClusters(1)).toEqual([1]);
    });
  });

  describe('fall direction', () => {
    const directionTests: Array<{ roll: number; expected: FallDirection }> = [
      { roll: 1, expected: 'front' },
      { roll: 2, expected: 'right' },
      { roll: 3, expected: 'right' },
      { roll: 4, expected: 'rear' },
      { roll: 5, expected: 'left' },
      { roll: 6, expected: 'left' },
    ];

    it.each(directionTests)(
      'should return $expected for D6 roll of $roll',
      ({ roll, expected }) => {
        const roller = makeDiceSequence([roll]);
        expect(resolveFall(50, Facing.North, roller).fallDirection).toBe(
          expected,
        );
      },
    );
  });

  // MegaMek TWRulesPSR.java:92-94: the unit turns by the roll less one.
  describe('getNewFacingFromFall', () => {
    it.each([
      [1, Facing.North],
      [2, Facing.Northeast],
      [3, Facing.Southeast],
      [4, Facing.South],
      [5, Facing.Southwest],
      [6, Facing.Northwest],
    ])('a roll of %i turns a north-facing unit to %i', (roll, facing) => {
      expect(getNewFacingFromFall(Facing.North, roll)).toBe(facing);
      expect(
        resolveFall(20, Facing.North, makeDiceSequence([roll, 3, 4])).newFacing,
      ).toBe(facing);
    });

    it('wraps past north', () => {
      expect(getNewFacingFromFall(Facing.Southwest, 4)).toBe(Facing.Northeast);
    });
  });

  // MegaMek TWRulesPSR.java:288-297 and TWGameManager.java:24927, 25007-25008.
  describe('fallDamageParts', () => {
    it.each([
      ['rounds 23 tons down', 23, {}, 1, 2, 0],
      [
        'halves a fall in the water the unit stands in',
        50,
        { waterDepth: 1 },
        1,
        0,
        2,
      ],
      [
        'halves the bank drop into water as deep',
        60,
        { height: 2, waterDepth: 2 },
        1,
        0,
        9,
      ],
      [
        'splits a drop higher than the water is deep',
        60,
        { height: 3, waterDepth: 1 },
        1,
        9,
        6,
      ],
      ['doubles under two gravities', 50, {}, 2, 10, 0],
      ['halves and rounds under half gravity', 50, {}, 0.5, 3, 0],
      ['does nothing without gravity', 50, {}, 0, 0, 0],
    ])('%s', (_label, tonnage, drop, gravity, surface, bottom) => {
      expect(fallDamageParts(tonnage, drop, gravity)).toEqual({
        surface,
        bottom,
      });
    });
  });

  describe('resolveFall', () => {
    it('lands an 80-ton unit in a 5-point and a 3-point group', () => {
      const result = resolveFall(
        80,
        Facing.North,
        makeDiceSequence([1, 3, 4, 5, 6]),
      );
      expect(result).toEqual({
        totalDamage: 8,
        clusters: [
          { damage: 5, location: 'center_torso', throughArmor: false },
          { damage: 3, location: 'left_arm', throughArmor: false },
        ],
        fallDirection: 'front',
        newFacing: Facing.North,
      });
    });

    it('adds a level of damage for each level fallen', () => {
      const result = resolveFall(
        60,
        Facing.North,
        makeDiceSequence([4, 3, 3, 4, 4, 5, 5, 3, 3]),
        { height: 2 },
      );
      expect(result.clusters.map((cluster) => cluster.damage)).toEqual([
        5, 5, 5, 3,
      ]);
      expect(result.fallDirection).toBe('rear');
      expect(result.newFacing).toBe(Facing.South);
    });

    it('groups the damage from the water surface and from the bottom apart', () => {
      const result = resolveFall(
        60,
        Facing.North,
        makeDiceSequence([1, 3, 4]),
        { height: 3, waterDepth: 1 },
      );
      expect(result.totalDamage).toBe(15);
      expect(result.clusters.map((cluster) => cluster.damage)).toEqual([
        5, 4, 5, 1,
      ]);
    });

    it.each([
      [1, 'center_torso'],
      [2, 'right_torso'],
      [4, 'center_torso_rear'],
      [6, 'left_torso'],
    ])('uses the table of the side it lands on for a %i', (roll, location) => {
      const result = resolveFall(
        20,
        Facing.North,
        makeDiceSequence([roll, 3, 4]),
      );
      expect(result.clusters[0].location).toBe(location);
    });

    it('marks a location roll of 2 as a possible through-armor critical', () => {
      const result = resolveFall(20, Facing.North, makeDiceSequence([1, 1, 1]));
      expect(result.clusters).toEqual([
        { damage: 2, location: 'center_torso', throughArmor: true },
      ]);
    });

    it('rolls no side when the side is fixed', () => {
      const result = resolveFall(20, Facing.North, makeDiceSequence([6, 6]), {
        fallRoll: 4,
      });
      expect(result.newFacing).toBe(Facing.South);
      expect(result.clusters[0].location).toBe('head');
    });
  });

  describe('resolveFallPilotDamageAvoidance', () => {
    it('applies the source-backed fall-height modifier and wounds on failure', () => {
      const rolls = [2, 3];
      const result = resolveFallPilotDamageAvoidance(
        5,
        2,
        () => rolls.shift() ?? 1,
      );

      expect(result).toMatchObject({
        targetNumber: 6,
        roll: 5,
        dice: [2, 3],
        passed: false,
        pilotDamage: 1,
      });
    });

    it('avoids fall pilot damage on a successful roll', () => {
      const rolls = [3, 3];
      const result = resolveFallPilotDamageAvoidance(
        5,
        2,
        () => rolls.shift() ?? 1,
      );

      expect(result).toMatchObject({
        targetNumber: 6,
        roll: 6,
        dice: [3, 3],
        passed: true,
        pilotDamage: 0,
      });
    });

    it.each(['dermal_armor', 'tsm_implant'] as const)(
      'honors source-backed Manei Domini fall-pilot-damage immunity for %s',
      (abilityId) => {
        const result = resolveFallPilotDamageAvoidance(5, 2, () => 1, [
          abilityId,
        ]);

        expect(result).toMatchObject({
          targetNumber: 6,
          dice: [],
          passed: true,
          pilotDamage: 0,
        });
      },
    );

    it('hurts an unconscious pilot without a roll', () => {
      const roller = jest.fn(() => 6);
      expect(
        resolveFallPilotDamageAvoidance(5, 0, roller, [], false),
      ).toMatchObject({ passed: false, pilotDamage: 1 });
      expect(roller).not.toHaveBeenCalled();
    });
  });

  describe('deterministic fall resolution', () => {
    it('should produce identical results with same dice sequence', () => {
      const roller1 = makeDiceSequence([3, 4, 5, 2, 1]);
      const roller2 = makeDiceSequence([3, 4, 5, 2, 1]);

      const result1 = resolveFall(80, Facing.North, roller1, { height: 1 });
      const result2 = resolveFall(80, Facing.North, roller2, { height: 1 });

      expect(result1.totalDamage).toBe(result2.totalDamage);
      expect(result1.fallDirection).toBe(result2.fallDirection);
      expect(result1.newFacing).toBe(result2.newFacing);
      expect(result1.clusters.length).toBe(result2.clusters.length);
      for (let i = 0; i < result1.clusters.length; i++) {
        expect(result1.clusters[i].damage).toBe(result2.clusters[i].damage);
        expect(result1.clusters[i].location).toBe(result2.clusters[i].location);
      }
    });
  });
});
