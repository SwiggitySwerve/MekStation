/**
 * Focused tonnage-precision tests for CalculationService and ValidationService.
 *
 * Local contract: MekStation applies 0.01 t (10 kg) precision at construction
 * decision and presentation boundaries while preserving raw additive component
 * precision. Overweight tolerance itself is sourced from pinned MegaMek
 * 48fcb2f64a1b3f2d575707ce5653dad64927b587 (TestEntity.java:1083,
 * TestXMLOption.java:54-55,148-150, UnitVerifierOptions.xml:34-36 -> 0 t for
 * BattleMechs).
 *
 * @spec openspec/specs/construction-services/spec.md
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';

import { CalculationService } from '../CalculationService';
import { calculateEditableComponentWeight } from '../CalculationService.calculations';
import { IEditableMech } from '../editableMech.types';
import { ValidationService } from '../ValidationService';

let armorWeightOverride: number | undefined;
let heatSinkWeightOverride: number | undefined;

jest.mock('@/services/units/unitLoaderService/armorCalculations', () => {
  const actual = jest.requireActual(
    '@/services/units/unitLoaderService/armorCalculations',
  );
  return {
    ...actual,
    calculateArmorTonnage: (...args: unknown[]) =>
      armorWeightOverride !== undefined
        ? armorWeightOverride
        : actual.calculateArmorTonnage(...args),
  };
});

jest.mock('@/utils/construction/heatSinkCalculations', () => {
  const actual = jest.requireActual(
    '@/utils/construction/heatSinkCalculations',
  );
  return {
    ...actual,
    calculateHeatSinkWeight: (...args: unknown[]) =>
      heatSinkWeightOverride !== undefined
        ? heatSinkWeightOverride
        : actual.calculateHeatSinkWeight(...args),
  };
});

/**
 * 50 t BattleMech with fixed non-armor/non-sink mass of 18.5 t:
 * structure (5.0) + standard 200 engine (8.5) + standard gyro (2.0) + cockpit (3.0) = 18.5 t.
 */
function createMech(overrides: Partial<IEditableMech> = {}): IEditableMech {
  return {
    id: 'precision-mech',
    chassis: 'Hunchback',
    variant: 'HBK-4G',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
    engineType: EngineType.STANDARD,
    engineRating: 200,
    walkMP: 4,
    structureType: InternalStructureType.STANDARD,
    gyroType: GyroType.STANDARD,
    cockpitType: CockpitType.STANDARD,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: {
      head: 9,
      centerTorso: 16,
      centerTorsoRear: 5,
      leftTorso: 12,
      leftTorsoRear: 4,
      rightTorso: 12,
      rightTorsoRear: 4,
      leftArm: 10,
      rightArm: 10,
      leftLeg: 12,
      rightLeg: 12,
    },
    heatSinkType: HeatSinkType.SINGLE,
    heatSinkCount: 10,
    equipment: [],
    isDirty: false,
    ...overrides,
  };
}

describe('Construction services hundredths-of-a-ton precision', () => {
  const calculationService = new CalculationService();
  const validationService = new ValidationService();

  afterEach(() => {
    armorWeightOverride = undefined;
    heatSinkWeightOverride = undefined;
  });

  it('accepts floating-point noise at the tonnage limit and reports zero remaining', () => {
    // 18.5 + (31.5 + 1e-14) = 50.00000000000001
    armorWeightOverride = 31.5 + 1e-14;
    const mech = createMech();

    expect(calculateEditableComponentWeight(mech)).toBeGreaterThan(50);
    expect(validationService.validateWeight(mech)).toEqual([]);

    const totals = calculationService.calculateTotals(mech);
    expect(totals.totalWeight).toBe(50);
    expect(totals.remainingWeight).toBe(0);
  });

  it('rejects a real +0.01 t overage and displays 0.01 tons instead of 0.0 tons', () => {
    // 18.5 + 31.51 = 50.01
    armorWeightOverride = 31.51;
    const mech = createMech();

    const errors = validationService.validateWeight(mech);
    expect(errors).toHaveLength(1);
    expect(errors[0].code).toBe('OVERWEIGHT');
    expect(errors[0].message).toBe('Mech exceeds maximum tonnage by 0.01 tons');
    expect(errors[0].details).toEqual({ totalWeight: 50.01, maxWeight: 50 });

    const totals = calculationService.calculateTotals(mech);
    expect(totals.totalWeight).toBe(50.01);
    expect(totals.remainingWeight).toBe(-0.01);
  });

  it('preserves one decimal place for whole-ton and half-ton diagnostic overages', () => {
    const mech = createMech();

    armorWeightOverride = 32.5; // 18.5 + 32.5 = 51.0 -> +1.0 tons
    expect(validationService.validateWeight(mech)[0].message).toBe(
      'Mech exceeds maximum tonnage by 1.0 tons',
    );

    armorWeightOverride = 32; // 18.5 + 32.0 = 50.5 -> +0.5 tons
    expect(validationService.validateWeight(mech)[0].message).toBe(
      'Mech exceeds maximum tonnage by 0.5 tons',
    );
  });

  it('sums raw component contributions before rounding rather than quantizing each part', () => {
    // Each contribution alone would round down to .50 / .00, but 31.504 + 0.004 = 31.508 -> 50.008 -> 50.01.
    armorWeightOverride = 31.504;
    heatSinkWeightOverride = 0.004;
    const mech = createMech();

    expect(calculateEditableComponentWeight(mech)).toBeCloseTo(50.008, 12);

    const errors = validationService.validateWeight(mech);
    expect(errors).toHaveLength(1);
    expect(errors[0].message).toBe('Mech exceeds maximum tonnage by 0.01 tons');

    const totals = calculationService.calculateTotals(mech);
    expect(totals.totalWeight).toBe(50.01);
    expect(totals.remainingWeight).toBe(-0.01);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'fails closed on unavailable component weight (%s) without forging zero',
    (badWeight) => {
      armorWeightOverride = badWeight;
      const mech = createMech();

      const errors = validationService.validateWeight(mech);
      expect(errors).toHaveLength(1);
      expect(errors[0].code).toBe('OVERWEIGHT');
      expect(errors[0].message).toContain('—');
      expect(errors[0].message).not.toMatch(/NaN|Infinity/);

      const totals = calculationService.calculateTotals(mech);
      expect(Number.isNaN(totals.totalWeight)).toBe(true);
      expect(Number.isNaN(totals.remainingWeight)).toBe(true);
    },
  );

  it.each([Number.NaN, Number.POSITIVE_INFINITY])(
    'fails closed on unavailable mech tonnage (%s) without forging zero',
    (badTonnage) => {
      const mech = createMech({ tonnage: badTonnage });

      const errors = validationService.validateWeight(mech);
      expect(errors).toHaveLength(1);
      expect(errors[0].code).toBe('OVERWEIGHT');
      expect(errors[0].message).toContain('—');
      expect(errors[0].message).not.toMatch(/NaN|Infinity/);

      const totals = calculationService.calculateTotals(mech);
      expect(Number.isNaN(totals.remainingWeight)).toBe(true);
    },
  );
});
