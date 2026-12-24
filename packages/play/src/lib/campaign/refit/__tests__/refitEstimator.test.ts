/**
 * Tests for the refit estimator.
 */

import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { RefitClass } from '@/types/campaign/Refit';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';

import { estimateRefit } from '../refitEstimator';

const BASE: MechBuildConfig = {
  tonnage: 50,
  engineRating: 250,
  engineType: EngineType.STANDARD,
  gyroType: GyroType.STANDARD,
  internalStructureType: InternalStructureType.STANDARD,
  armorType: ArmorTypeEnum.STANDARD,
  totalArmorPoints: 160,
  cockpitType: CockpitType.STANDARD,
  heatSinkType: HeatSinkType.SINGLE,
  totalHeatSinks: 10,
  jumpMP: 0,
};

describe('estimateRefit', () => {
  it('estimates an equipment swap lower than a chassis conversion in both cost and hours', () => {
    const swap = estimateRefit(BASE, { ...BASE, gyroType: GyroType.STANDARD });
    const conversion = estimateRefit(BASE, { ...BASE, engineRating: 320 });

    expect(conversion.estimatedCost).toBeGreaterThan(swap.estimatedCost);
    expect(conversion.estimatedHours).toBeGreaterThan(swap.estimatedHours);
  });

  it('estimates a variant upgrade between equipment swap and chassis conversion', () => {
    const swap = estimateRefit(BASE, { ...BASE });
    const variant = estimateRefit(BASE, { ...BASE, totalArmorPoints: 200 });
    const conversion = estimateRefit(BASE, { ...BASE, engineRating: 320 });

    expect(variant.estimatedCost).toBeGreaterThan(swap.estimatedCost);
    expect(variant.estimatedCost).toBeLessThan(conversion.estimatedCost);
  });

  it('is deterministic for the same diff', () => {
    const target: MechBuildConfig = { ...BASE, totalArmorPoints: 190 };
    const a = estimateRefit(BASE, target);
    const b = estimateRefit(BASE, target);
    expect(a).toEqual(b);
  });

  it('produces positive cost and hours even for an identical target', () => {
    const estimate = estimateRefit(BASE, { ...BASE });
    expect(estimate.estimatedCost).toBeGreaterThan(0);
    expect(estimate.estimatedHours).toBeGreaterThan(0);
    expect(estimate.changedFieldCount).toBe(0);
  });

  it('scales the estimate with the number of changed fields', () => {
    const oneField = estimateRefit(BASE, { ...BASE, totalArmorPoints: 200 });
    const twoFields = estimateRefit(BASE, {
      ...BASE,
      totalArmorPoints: 200,
      totalHeatSinks: 14,
    });
    expect(twoFields.changedFieldCount).toBe(2);
    expect(twoFields.estimatedHours).toBeGreaterThan(oneField.estimatedHours);
  });
});

describe('estimateRefit with a changed loadout', () => {
  it('counts it once as changed equipment, the cheapest class', () => {
    const swapped = estimateRefit(BASE, BASE, true);
    expect(swapped).toEqual({
      refitClass: RefitClass.EquipmentSwap,
      estimatedCost: 85_000,
      estimatedHours: 20,
      changedFieldCount: 1,
    });
  });

  it('adds nothing to a gyro change, which is already changed equipment', () => {
    const gyro = { ...BASE, gyroType: GyroType.COMPACT };
    expect(estimateRefit(BASE, gyro, true)).toEqual(estimateRefit(BASE, gyro));
  });

  it('keeps the class of a heavier change', () => {
    const engine = { ...BASE, engineRating: 300 };
    expect(estimateRefit(BASE, engine, true)).toMatchObject({
      refitClass: RefitClass.ChassisConversion,
      changedFieldCount: 2,
    });
  });
});
