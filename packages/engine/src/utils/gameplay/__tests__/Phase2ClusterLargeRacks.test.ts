/**
 * Phase 2.1 independent examples: cluster hits for racks above 20.
 *
 * Reference: MegaMek goalPin 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (config/reference-policy/derivation.json goalPins.megamek), read via git show:
 * - Compute.java:164-195  clusterHitsTable rows {size, roll2..roll12}; explicit rows
 *   for every size 1-30 and 40.
 * - Compute.java:5579-5583 an exact row is used directly with one 2d6 roll, so an
 *   MRM-30 reads row 30 and an MRM-40 reads row 40 (no splitting into 20s).
 * - Compute.java:5587-5594 sizes absent from the table (e.g. 35, 45) take the
 *   largest smaller row plus a fresh missilesHit roll for the remainder; that path
 *   needs independent rolls, tested below with fixed dice.
 * Total Warfare edition/page not verified here; the Java pin is the citation.
 *
 * Rows below are copied from the pinned Java table, not from the app.
 * Red cases are deliberate: they record current defects and must not be blessed.
 */
import type { IWeapon } from '@/simulation/ai/types';

import { resolveSpecialProjectileHit } from '@/simulation/runner/phases/weaponAttackFiringModeProjectiles';
import { getClusterHits } from '@/types/validation/DamageSystem';

import { lookupClusterHits } from '../clusterWeapons';
import { resolveMissileClusterDamage } from '../gameSessionAttackResolution.ams';

// Compute.java:185-195 at the pin; index 0 is roll 2, index 10 is roll 12.
const JAVA_ROWS: Readonly<Record<number, readonly number[]>> = {
  21: [7, 7, 9, 13, 13, 13, 13, 17, 17, 21, 21],
  22: [7, 7, 9, 14, 14, 14, 14, 18, 18, 22, 22],
  23: [7, 7, 10, 15, 15, 15, 15, 19, 19, 23, 23],
  24: [8, 8, 10, 16, 16, 16, 16, 20, 20, 24, 24],
  25: [8, 8, 10, 16, 16, 16, 16, 21, 21, 25, 25],
  26: [9, 9, 11, 17, 17, 17, 17, 21, 21, 26, 26],
  27: [9, 9, 11, 17, 17, 17, 17, 22, 22, 27, 27],
  28: [9, 9, 11, 17, 17, 17, 17, 23, 23, 28, 28],
  29: [10, 10, 12, 18, 18, 18, 18, 23, 23, 29, 29],
  30: [10, 10, 12, 18, 18, 18, 18, 24, 24, 30, 30],
  40: [12, 12, 18, 24, 24, 24, 24, 32, 32, 40, 40],
};

// Neighbor control: row 20 already matches (Compute.java:184).
const JAVA_ROW_20 = [6, 6, 9, 12, 12, 12, 12, 16, 16, 20, 20];

function fixedRoll(total: number) {
  const first = Math.min(6, total - 1);
  return () => ({
    dice: [first, total - first] as const,
    total,
    isSnakeEyes: total === 2,
    isBoxcars: total === 12,
  });
}

function mrm(rack: number): IWeapon {
  return {
    id: `mrm-${rack}`,
    name: `MRM ${rack}`,
    damage: rack,
    heat: 1,
    minRange: 0,
    shortRange: 3,
    mediumRange: 8,
    longRange: 15,
    ammoPerTon: -1,
    destroyed: false,
  };
}

describe('Phase 2.1 cluster table owner for racks above 20 (Compute.java:164-195)', () => {
  it.each(JAVA_ROW_20.map((hits, i) => [i + 2, hits]))(
    'control: rack 20 roll %s gives %s',
    (roll, hits) => {
      expect(lookupClusterHits(roll, 20)).toBe(hits);
    },
  );

  describe.each(
    Object.entries(JAVA_ROWS).map(([size, row]) => [Number(size), row]),
  )('rack %s', (size, row) => {
    it.each((row as readonly number[]).map((hits, i) => [i + 2, hits]))(
      'roll %s gives %s hits',
      (roll, hits) => {
        expect(lookupClusterHits(roll, size as number)).toBe(hits);
      },
    );
  });

  it('audit examples on a roll of 7: 25 -> 16, 30 -> 18, 40 -> 24', () => {
    expect([25, 30, 40].map((size) => lookupClusterHits(7, size))).toEqual([
      16, 18, 24,
    ]);
  });

  it('validation helper DamageSystem.getClusterHits agrees on a roll of 7', () => {
    expect([25, 30, 40].map((size) => getClusterHits(7, size))).toEqual([
      16, 18, 24,
    ]);
  });
});

describe('Phase 2.1 live callers do not split large racks before the lookup', () => {
  it.each([
    [30, 7, 18],
    [40, 7, 24],
    // Total Warfare reads the roll as it falls: TWRulesWeapons.java:103-126
    // changes it only for an Apollo system.
    [30, 11, 30],
    [40, 4, 18],
  ])(
    'session resolveMissileClusterDamage: MRM-%s roll %s lands %s',
    (rack, roll, hits) => {
      expect(
        resolveMissileClusterDamage({
          weaponId: `mrm-${rack}-0`,
          weaponName: `MRM ${rack}`,
          damage: rack,
          diceRoller: fixedRoll(roll),
        }),
      ).toBe(hits);
    },
  );

  it.each([
    [30, 7, 18],
    [40, 7, 24],
    [30, 11, 30],
    [40, 4, 18],
  ])(
    'runner resolveSpecialProjectileHit: MRM-%s roll %s lands %s',
    (rack, roll, hits) => {
      const weapon = mrm(rack);
      const first = Math.min(6, roll - 1);
      const d6Roller = jest
        .fn()
        .mockReturnValueOnce(first)
        .mockReturnValueOnce(roll - first);
      const result = resolveSpecialProjectileHit({
        baseWeapon: weapon,
        shotWeapon: weapon,
        selectedMode: undefined,
        d6Roller,
      });
      expect(result.projectileCount).toBe(hits);
      expect(result.weapon.damage).toBe(hits);
    },
  );
});

// Compute.java:5587-5594. First roll 2, last roll 12. Reusing 2 for
// the remainder or taking an extra roll on an exact 40 both fail.
it.each([
  [35, [2, 12], 15],
  [45, [2, 12], 17],
  [75, [2, 7, 12], 35],
] as const)(
  'rolls each part of an unlisted rack of %i independently',
  (rack, rolls, expected) => {
    const queue = [...rolls];
    const damage = resolveMissileClusterDamage({
      weaponId: 'lrm-' + rack + '-0',
      weaponName: 'LRM ' + rack,
      damage: rack,
      diceRoller: () => fixedRoll(queue.shift()!)(),
    });
    expect(damage).toBe(expected);
    expect(queue).toHaveLength(0);
    const dice = rolls.flatMap((total) => [
      Math.min(total - 1, 6),
      Math.max(1, total - 6),
    ]);
    const weapon = {
      ...mrm(rack),
      id: 'lrm-' + rack + '-0',
      name: 'LRM ' + rack,
    };
    const hit = resolveSpecialProjectileHit({
      baseWeapon: weapon,
      shotWeapon: weapon,
      selectedMode: undefined,
      d6Roller: () => dice.shift()!,
    });
    expect(hit.projectileCount).toBe(expected);
    expect(dice).toHaveLength(0);
  },
);
