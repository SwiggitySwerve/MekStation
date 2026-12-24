/**
 * Hits of battle armor weapons (MegaMek WeaponHandler.calcHits,
 * MissileWeaponHandler and SRMHandler).
 */
import { describe, expect, it } from '@jest/globals';

import { resolveSquadWeaponHits } from '../squadFire';

/** A d6 that returns the listed faces in order and fails past the end. */
function dice(...faces: number[]): () => number {
  return () => {
    const face = faces.shift();
    if (face === undefined) throw new Error('unexpected die roll');
    return face;
  };
}

const laser = {
  activeTroopers: 5,
  carriedBy: 'squad' as const,
  isMissile: false,
  damagePerHit: 3,
};

describe('resolveSquadWeaponHits', () => {
  it('hits with cluster-table troopers, one group each', () => {
    expect(resolveSquadWeaponHits({ ...laser, d6Roller: dice(3, 4) })).toEqual({
      hits: 3,
      groups: [3, 3, 3],
      rolls: [7],
    });
  });

  it.each(['trooper', 'support'] as const)(
    'hits once without a roll for a %s weapon',
    (carriedBy) => {
      expect(
        resolveSquadWeaponHits({ ...laser, carriedBy, d6Roller: dice() }),
      ).toEqual({ hits: 1, groups: [3], rolls: [] });
    },
  );

  it('rolls SRMs for all the squad and lands them one by one', () => {
    // 5 launchers x 2 = 10 missiles; roll 7 hits 6.
    expect(
      resolveSquadWeaponHits({
        ...laser,
        isMissile: true,
        rackSize: 2,
        damagePerHit: 2,
        d6Roller: dice(3, 4),
      }),
    ).toEqual({ hits: 6, groups: [2, 2, 2, 2, 2, 2], rolls: [7] });
  });

  it('lands other missiles in groups of five', () => {
    // 5 x LRM 5 = 25 missiles; roll 7 hits 16.
    expect(
      resolveSquadWeaponHits({
        ...laser,
        isMissile: true,
        rackSize: 5,
        damagePerHit: 1,
        d6Roller: dice(3, 4),
      }).groups,
    ).toEqual([5, 5, 5, 1]);
  });

  it('lands one launcher per shooter on a platoon without a roll', () => {
    expect(
      resolveSquadWeaponHits({
        ...laser,
        isMissile: true,
        rackSize: 4,
        damagePerHit: 2,
        targetIsPlatoon: true,
        d6Roller: dice(),
      }),
    ).toEqual({ hits: 5, groups: [8, 8, 8, 8, 8], rolls: [] });
  });

  it('hits nothing with no troopers', () => {
    expect(
      resolveSquadWeaponHits({ ...laser, activeTroopers: 0, d6Roller: dice() }),
    ).toEqual({ hits: 0, groups: [], rolls: [] });
  });
});
