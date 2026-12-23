/**
 * Focused tonnage-precision tests for constructionRules.
 *
 * Local contract: hundredths-of-a-ton (0.01 t) precision at construction
 * decision and presentation boundaries, sharing packages/engine/src/utils/validation/unitWeight.ts
 * (pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587 TestEntity.java:1083).
 *
 * @spec openspec/specs/construction-rules-core/spec.md
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';

import type { MechBuildConfig } from '../types';

import {
  calculateRemainingTonnage,
  calculateStructuralWeight,
  validateTonnage,
} from '../tonnage';
import { validateConstruction } from '../validation';

let armorWeightOverride: number | undefined;
let heatSinkWeightOverride: number | undefined;
let jumpJetWeightOverride: number | undefined;

jest.mock('../../armorCalculations', () => {
  const actual = jest.requireActual('../../armorCalculations');
  return {
    ...actual,
    calculateArmorWeight: (...args: unknown[]) =>
      armorWeightOverride !== undefined
        ? armorWeightOverride
        : actual.calculateArmorWeight(...args),
  };
});

jest.mock('../../heatSinkCalculations', () => {
  const actual = jest.requireActual('../../heatSinkCalculations');
  return {
    ...actual,
    calculateHeatSinkWeight: (...args: unknown[]) =>
      heatSinkWeightOverride !== undefined
        ? heatSinkWeightOverride
        : actual.calculateHeatSinkWeight(...args),
  };
});

jest.mock('../../movementCalculations', () => {
  const actual = jest.requireActual('../../movementCalculations');
  return {
    ...actual,
    calculateJumpJetWeight: (...args: unknown[]) =>
      jumpJetWeightOverride !== undefined
        ? jumpJetWeightOverride
        : actual.calculateJumpJetWeight(...args),
  };
});

/**
 * 50 t BattleMech with fixed non-armor/non-sink mass of 18.5 t:
 * structure (5.0) + standard 200 engine (8.5) + standard gyro (2.0) + cockpit (3.0) = 18.5 t.
 */
function createConfig(
  overrides: Partial<MechBuildConfig> = {},
): MechBuildConfig {
  return {
    tonnage: 50,
    engineRating: 200,
    engineType: EngineType.STANDARD,
    gyroType: GyroType.STANDARD,
    internalStructureType: InternalStructureType.STANDARD,
    armorType: ArmorTypeEnum.STANDARD,
    totalArmorPoints: 160,
    cockpitType: CockpitType.STANDARD,
    heatSinkType: HeatSinkType.SINGLE,
    totalHeatSinks: 10,
    jumpMP: 0,
    ...overrides,
  };
}

describe('constructionRules hundredths-of-a-ton precision', () => {
  afterEach(() => {
    armorWeightOverride = undefined;
    heatSinkWeightOverride = undefined;
    jumpJetWeightOverride = undefined;
  });

  it('accepts floating-point noise at the tonnage limit while preserving raw structural sum', () => {
    // 18.5 + (31.5 + 1e-14) = 50.00000000000001
    armorWeightOverride = 31.5 + 1e-14;
    const config = createConfig();

    expect(calculateStructuralWeight(config)).toBeGreaterThan(50);

    const result = validateConstruction(config);
    expect(result.isValid).toBe(true);
    expect(result.errors).toEqual([]);
    expect(result.totalWeight).toBe(50);
    expect(result.remainingTonnage).toBe(0);
    expect(calculateRemainingTonnage(config)).toBe(0);
  });

  it('rejects a real +0.01 t overage and formats diagnostic tonnage without float noise', () => {
    // 18.5 + 31.510000000000005 = 50.010000000000005
    armorWeightOverride = 31.510000000000005;
    const config = createConfig();

    const result = validateConstruction(config);
    expect(result.isValid).toBe(false);
    expect(result.totalWeight).toBe(50.01);
    expect(result.remainingTonnage).toBe(-0.01);
    expect(result.errors).toContain(
      'Total weight (50.01t) exceeds tonnage (50t)',
    );
    expect(calculateRemainingTonnage(config)).toBe(0);
  });

  it('computes exact hundredths remaining tonnage without subtraction drift', () => {
    // 18.5 + 31.49 = 49.99 -> 50 - 49.99 = 0.01 (not 0.00999999999999801)
    armorWeightOverride = 31.49;
    const config = createConfig();

    expect(calculateRemainingTonnage(config)).toBe(0.01);
    const result = validateConstruction(config);
    expect(result.isValid).toBe(true);
    expect(result.remainingTonnage).toBe(0.01);
  });

  it('sums raw step weights before rounding rather than quantizing each contribution', () => {
    // 31.504 + 0.004 = 31.508 -> total 50.008 -> rounds to 50.01 (overweight).
    armorWeightOverride = 31.504;
    heatSinkWeightOverride = 0.004;
    const config = createConfig();

    const result = validateConstruction(config);
    expect(result.isValid).toBe(false);
    expect(result.totalWeight).toBe(50.01);
    expect(result.remainingTonnage).toBe(-0.01);
    expect(result.errors).toContain(
      'Total weight (50.01t) exceeds tonnage (50t)',
    );
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'fails closed on unavailable armor weight (%s) without forging zero',
    (badWeight) => {
      armorWeightOverride = badWeight;
      const config = createConfig();

      const result = validateConstruction(config);
      expect(result.isValid).toBe(false);
      expect(Number.isNaN(result.totalWeight)).toBe(true);
      expect(Number.isNaN(result.remainingTonnage)).toBe(true);
      expect(result.errors.some((e) => e.includes('—'))).toBe(true);
      expect(result.errors.some((e) => /NaN|Infinity/.test(e))).toBe(false);
      expect(Number.isNaN(calculateRemainingTonnage(config))).toBe(true);
    },
  );

  it('fails closed when movement equipment weight is NaN even if jumpMP is 0', () => {
    jumpJetWeightOverride = Number.NaN;
    const config = createConfig({ jumpMP: 0 });

    const result = validateConstruction(config);
    expect(result.isValid).toBe(false);
    expect(Number.isNaN(result.totalWeight)).toBe(true);
    expect(Number.isNaN(result.remainingTonnage)).toBe(true);
    expect(result.errors.some((e) => e.includes('—'))).toBe(true);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'rejects unavailable chassis tonnage (%s) with unavailable diagnostic and no superheavy warning',
    (badTonnage) => {
      const step = validateTonnage(badTonnage);
      expect(step.isValid).toBe(false);
      expect(step.warnings).toEqual([]);
      expect(step.errors.some((e) => e.includes('—'))).toBe(true);
      expect(step.errors.some((e) => /NaN|Infinity/.test(e))).toBe(false);
    },
  );
});
