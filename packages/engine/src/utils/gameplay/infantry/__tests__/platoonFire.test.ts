/**
 * Infantry weapon fire: damage per trooper, troopers hit, damage and groups
 * (MegaMek ConvInfantry.getDamagePerTrooper, InfantryWeaponHandler).
 */
import { describe, expect, it } from '@jest/globals';

import { infantryDamagePerTrooper, resolvePlatoonFire } from '../platoonFire';
import { trooperIndexOf, trooperLocation } from '../smallUnitLocations';

/** A d6 that returns the listed faces in order and fails past the end. */
function dice(...faces: number[]): () => number {
  return () => {
    const face = faces.shift();
    if (face === undefined) throw new Error('unexpected die roll');
    return face;
  };
}

const shot = {
  survivingTroopers: 21,
  damagePerTrooper: 0.52,
  targetIsPlatoon: false,
  targetIsMechanized: false,
  burst: false,
};

describe('infantryDamagePerTrooper', () => {
  it('caps the primary weapon at 0.6 but not the secondary', () => {
    expect(
      infantryDamagePerTrooper({ primaryDamage: 1.2, squadSize: 7 }),
    ).toBeCloseTo(0.6, 10);
    expect(
      infantryDamagePerTrooper({
        primaryDamage: 1.2,
        secondaryDamage: 1.5,
        squadSize: 5,
        secondaryPerSquad: 2,
      }),
    ).toBeCloseTo((0.6 * 3 + 1.5 * 2) / 5, 10);
  });
});

describe('resolvePlatoonFire', () => {
  it('rolls troopers hit on the cluster table and deals groups of 2', () => {
    // 2d6 = 7 on the 21 column hits 13; round(0.52 x 13) = 7.
    expect(resolvePlatoonFire({ ...shot, d6Roller: dice(3, 4) })).toEqual({
      troopersHit: 13,
      damage: 7,
      groups: [2, 2, 2, 1],
    });
  });

  it('adds 1D6 for a burst weapon against a platoon, in one amount', () => {
    expect(
      resolvePlatoonFire({
        ...shot,
        targetIsPlatoon: true,
        burst: true,
        d6Roller: dice(3, 4, 5),
      }),
    ).toEqual({ troopersHit: 13, damage: 12, groups: [12] });
  });

  it('adds no burst die against other targets', () => {
    expect(
      resolvePlatoonFire({ ...shot, burst: true, d6Roller: dice(3, 4) }).damage,
    ).toBe(7);
  });

  it('halves against mechanized infantry, rounding down', () => {
    expect(
      resolvePlatoonFire({
        ...shot,
        targetIsPlatoon: true,
        targetIsMechanized: true,
        d6Roller: dice(3, 4),
      }).damage,
    ).toBe(3);
  });

  it('splits a strength over 30 into two cluster rolls', () => {
    // 36 = 30 (roll 12: 30) + 6 (roll 2: 2).
    expect(
      resolvePlatoonFire({
        ...shot,
        survivingTroopers: 36,
        d6Roller: dice(6, 6, 1, 1),
      }).troopersHit,
    ).toBe(32);
  });

  it('rolls nothing with nobody left to shoot', () => {
    expect(
      resolvePlatoonFire({ ...shot, survivingTroopers: 0, d6Roller: dice() }),
    ).toEqual({ troopersHit: 0, damage: 0, groups: [] });
  });
});

describe('small unit locations', () => {
  it('names troopers from 1 and reads the index back', () => {
    expect(trooperLocation(0)).toBe('trooper_1');
    expect(trooperIndexOf('trooper_6')).toBe(5);
    expect(trooperIndexOf('platoon')).toBeUndefined();
  });
});
