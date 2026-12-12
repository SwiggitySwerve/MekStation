/**
 * @spec openspec/changes/verify-shared-unit-calculations/specs/battle-value-system/spec.md
 * MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * BVCalculator.java:651-687,889-895,1128-1137, MekBVCalculator.java:273-295,571-579,
 * Compute.java:3124-3145 and HeatTrackingBVCalculator.java:108-147.
 */
import { deriveDefensiveMovementInputs } from '../../../../scripts/validate-bv-calculator-setup';
import { calculateDefensiveBV } from '../battleValueDefensive';
import { calculateHeatTrackedWeapons } from '../battleValueHeatTracking';
import { calculateOffensiveSpeedFactor } from '../battleValueMovement';

describe('independent BV examples', () => {
  it.each([
    // Six MP gives TMM 2. Jumping alone adds one. The 4 MP run gives 1.
    [4, 0, 6, 2, 1.2],
    [4, 6, 0, 3, 1.3],
    [4, 4, 6, 2, 1.2],
    [4, 5, 6, 3, 1.3],
    [10, 5, 6, 4, 1.4],
    [0, 0, 1, 0, 1],
    [0, 1, 0, 1, 1.1],
    [0, 25, 0, 7, 1.7],
  ])('run %i, jump %i, underwater %i', (runMP, jumpMP, umuMP, tmm, factor) => {
    const result = calculateDefensiveBV({
      totalArmorPoints: 100,
      totalStructurePoints: 40,
      tonnage: 40,
      runMP,
      jumpMP,
      umuMP,
    });
    expect(result.defensiveFactor).toBe(factor);
    expect(
      deriveDefensiveMovementInputs(runMP, jumpMP, umuMP).correctMaxTMM,
    ).toBe(tmm);
  });

  it('uses the larger of the two secondary movement modes once on offense', () => {
    // 7 + round(5/2) = 10, 1.5^1.2 = 1.6267... before rounding.
    expect(calculateOffensiveSpeedFactor(7, 5, 4)).toBe(1.63);
    expect(calculateOffensiveSpeedFactor(7, 4, 5)).toBe(1.63);
  });

  it('keeps the crossing installation at full BV, including at the exact cutoff', () => {
    const mounts = [
      { bv: 20, heat: 2 },
      { bv: 60, heat: 6 },
      { bv: 40, heat: 4 },
    ];
    const values = (limit: number) =>
      calculateHeatTrackedWeapons(mounts, limit).map(
        (mount) => mount.adjustedBV,
      );
    expect(values(9)).toEqual([60, 40, 10]);
    expect(values(10)).toEqual([60, 40, 10]);
    expect(values(11)).toEqual([60, 40, 20]);
  });
});
