/**
 * Two-decimal tonnage precision tests for vehicle construction rules.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`) defines the underlying vehicle
 * construction rules (TestEntity.java:1083, TestTank.java:182-234,744-760,
 * 842-879, TestSupportVehicle.java:754-797, EntityWeightClass.java:76).
 * MekStation applies a local policy override at decision and presentation
 * boundaries using integer hundredths (`packages/engine/src/utils/physical/tonnage.ts` and
 * `packages/engine/src/utils/validation/unitWeight.ts`) without altering component formulas,
 * raw authored facts, exact totals, the 4.999 t structural threshold, or
 * pinned kilogram rounding.
 */

import type { IEquipmentItem } from '@/types/equipment';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  EngineType,
  VehicleOnlyEngineType,
} from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { isSmallSupportVehicle } from '../engine';
import {
  computePowerAmplifierWeight,
  validatePowerAmplifiers,
} from '../powerAmplifier';
import { VehicleStructureType } from '../structure';
import { ceilSupportWeight } from '../supportRounding';
import {
  computeTurretWeight,
  computeVehicleTurretMechanismWeight,
  getVehicleTurretMechanismFigures,
  validateTurretWeight,
} from '../turret';
import {
  validateVehicleConstruction,
  type VehicleValidationInput,
} from '../vehicleValidation';
import { computeVehicleWeightBreakdown } from '../weightComposition';

function makeValidationInput(
  overrides: Partial<VehicleValidationInput> = {},
): VehicleValidationInput {
  return {
    tonnage: 50,
    motionType: GroundMotionType.TRACKED,
    engineType: EngineType.STANDARD,
    cruiseMP: 4,
    turretType: TurretType.SINGLE,
    turretEquipmentWeight: 10,
    turretStructureWeight: 1,
    secondaryTurretEquipmentWeight: 0,
    secondaryTurretStructureWeight: 0,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: {},
    energyWeaponWeight: 0,
    powerAmpWeight: 0,
    structureType: VehicleStructureType.STANDARD,
    ...overrides,
  };
}

describe('vehicle power amplifier hundredths precision', () => {
  it.each([0.5, 0.5 - 1e-12, 0.499, 0.496, 0.495, 0.504])(
    'accepts declared power amp %s t within sub-cent drift of required 0.5 t',
    (declared) => {
      const result = validatePowerAmplifiers(EngineType.ICE, 5, declared);
      expect(result.isValid).toBe(true);
      expect(result.errors).toEqual([]);
    },
  );

  it.each([0.494999, 0.494, 0.49, 0])(
    'rejects genuine -0.01 t or greater deficit (%s t vs 0.5 t)',
    (declared) => {
      const result = validatePowerAmplifiers(EngineType.ICE, 5, declared);
      expect(result.isValid).toBe(false);
      expect(result.errors).toEqual([
        expect.objectContaining({
          ruleId: 'VAL-VEHICLE-POWER-AMP',
          message: expect.stringContaining('need 0.5t'),
        }),
      ]);
    },
  );

  it.each([Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY])(
    'fails closed on nonfinite declared power amp weight %s',
    (declared) => {
      const result = validatePowerAmplifiers(EngineType.ICE, 5, declared);
      expect(result.isValid).toBe(false);
      expect(result.errors).toHaveLength(1);
    },
  );

  it('preserves the component formula for computePowerAmplifierWeight', () => {
    expect(computePowerAmplifierWeight(5)).toBe(0.5);
    expect(computePowerAmplifierWeight(5.0001)).toBe(1);
  });
});

describe('vehicle turret hundredths precision', () => {
  it.each([1, 1 + 1e-12, 1 - 1e-12, 1.004999, 0.995])(
    'accepts declared turret mechanism %s t within sub-cent drift of 1 t',
    (declared) => {
      expect(validateTurretWeight(TurretType.SINGLE, 10, declared)).toEqual([]);
    },
  );

  it.each([
    [1.005, '1.01t'],
    [1.01, '1.01t'],
    [0.994999, '0.99t'],
    [0.99, '0.99t'],
  ])(
    'rejects genuine ±0.01 t turret mismatch (%s t -> %s)',
    (declared, formatted) => {
      const errors = validateTurretWeight(TurretType.SINGLE, 10, declared);
      expect(errors).toEqual([
        {
          ruleId: 'VAL-VEHICLE-TURRET',
          message: `Turret mechanism weight should be 1t — found ${formatted}`,
        },
      ]);
    },
  );

  it('evaluates Omni allowance overload and remaining allowance in integer hundredths while preserving raw allowance', () => {
    const subCent = getVehicleTurretMechanismFigures({
      type: TurretType.SINGLE,
      equipmentWeight: 5, // required = 0.5 t
      isOmni: true,
      baseChassisWeight: 0.495,
    });
    expect(subCent.allowance).toBe(0.495);
    expect(subCent.required).toBe(0.5);
    expect(subCent.allowanceOverloaded).toBe(false);
    expect(subCent.remaining).toBe(0);
    expect(Object.is(subCent.remaining, -0)).toBe(false);

    const overByCent = getVehicleTurretMechanismFigures({
      type: TurretType.SINGLE,
      equipmentWeight: 5, // required = 0.5 t
      isOmni: true,
      baseChassisWeight: 0.494,
    });
    expect(overByCent.allowance).toBe(0.494);
    expect(overByCent.allowanceOverloaded).toBe(true);
    expect(overByCent.remaining).toBe(-0.01);

    const cleanFraction = getVehicleTurretMechanismFigures({
      type: TurretType.SINGLE,
      equipmentWeight: 10, // required = 1 t
      isOmni: true,
      baseChassisWeight: 1.15,
    });
    expect(cleanFraction.remaining).toBe(0.15);
    expect(cleanFraction.allowanceOverloaded).toBe(false);
  });

  it('keeps unknown turret mass explicit without fabricating overload or remaining', () => {
    const unknown = getVehicleTurretMechanismFigures({
      type: TurretType.SINGLE,
      equipmentWeight: null,
      isOmni: true,
      baseChassisWeight: 0.5,
    });
    expect(unknown.required).toBeNull();
    expect(unknown.allowanceOverloaded).toBeNull();
    expect(unknown.remaining).toBeNull();
  });

  it('preserves computeTurretWeight half-ton formula and raw Omni assignment', () => {
    expect(computeTurretWeight(TurretType.SINGLE, 5.0001)).toBe(1);
    expect(
      computeVehicleTurretMechanismWeight({
        type: TurretType.SINGLE,
        equipmentWeight: 2.5,
        isOmni: true,
        baseChassisWeight: 0.25,
      }),
    ).toEqual({ weight: 0.5, allowanceOverloaded: true, issues: [] });
  });
});

describe('vehicle weight composition and validation hundredths precision', () => {
  const baseState = createDefaultVehicleState({
    name: 'Precision Probe',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });

  function breakdownWithEquipmentWeight(
    tonnage: number,
    weights: readonly number[],
  ) {
    const state = {
      ...baseState,
      tonnage,
      engineRating: 100,
      cruiseMP: 2,
      armorTonnage: 0,
      turret: null,
      secondaryTurret: null,
      equipment: weights.map((_, i) => ({
        id: `eq-${i}`,
        equipmentId: `eq-${i}`,
        name: `eq-${i}`,
        location: VehicleLocation.BODY,
        isRearMounted: false,
        isTurretMounted: false,
        isSponsonMounted: false,
      })),
    };
    return computeVehicleWeightBreakdown(state, (id) => {
      const idx = Number(id.replace('eq-', ''));
      return {
        id,
        name: id,
        weight: weights[idx],
        heat: 0,
      } as IEquipmentItem;
    });
  }

  it('absorbs sub-cent drift into exact 0 remaining and rejects genuine +0.01 t excess', () => {
    // 50 t tracked fusion 100: engine 4.5, controls 2.5, lift 0, structure 5 => fixed 12 t, free 38 t
    const atLimit = breakdownWithEquipmentWeight(50, [37.7, 0.1, 0.2, 0.004]);
    expect(atLimit.isComplete).toBe(true);
    expect(atLimit.remaining).toBe(0);
    expect(atLimit.exact).toBeCloseTo(50.004, 12);
    expect(Object.is(atLimit.remaining, -0)).toBe(false);

    const overByHalfCent = breakdownWithEquipmentWeight(
      50,
      [37.7, 0.1, 0.2, 0.005],
    );
    expect(overByHalfCent.isComplete).toBe(true);
    expect(overByHalfCent.remaining).toBe(-0.01);
    expect(overByHalfCent.exact).toBeCloseTo(50.005, 12);

    const cleanResidual = breakdownWithEquipmentWeight(50, [37.89]);
    expect(cleanResidual.remaining).toBe(0.11);
  });

  it('enforces strict 0 t limit in validateVehicleConstruction and keeps null totalWeight incomplete', () => {
    for (const unitType of [
      UnitType.VEHICLE,
      UnitType.VTOL,
      UnitType.SUPPORT_VEHICLE,
    ] as const) {
      const motionType =
        unitType === UnitType.VTOL
          ? GroundMotionType.VTOL
          : GroundMotionType.TRACKED;
      const turretType =
        unitType === UnitType.VTOL ? TurretType.CHIN : TurretType.SINGLE;

      const atLimit = validateVehicleConstruction(
        makeValidationInput({
          unitType,
          motionType,
          turretType,
          totalWeight: 50.004999,
        }),
      );
      expect(
        atLimit.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-WEIGHT'),
      ).toEqual([]);

      const overLimit = validateVehicleConstruction(
        makeValidationInput({
          unitType,
          motionType,
          turretType,
          totalWeight: 50.005,
        }),
      );
      expect(
        overLimit.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-WEIGHT'),
      ).toEqual([
        {
          ruleId: 'VAL-VEHICLE-WEIGHT',
          message: 'Total weight (50.01t) exceeds tonnage (50t)',
        },
      ]);
    }

    const unknownTotal = validateVehicleConstruction(
      makeValidationInput({ totalWeight: null }),
    );
    expect(unknownTotal.isComplete).toBe(false);
    expect(unknownTotal.isValid).toBe(false);

    const nanTotal = validateVehicleConstruction(
      makeValidationInput({ totalWeight: Number.NaN }),
    );
    expect(nanTotal.isValid).toBe(false);
    expect(nanTotal.errors.some((e) => e.ruleId === 'VAL-VEHICLE-WEIGHT')).toBe(
      true,
    );
  });

  it('preserves the 4.999 t structural small-support threshold and pinned kg rounding', () => {
    expect(isSmallSupportVehicle(4.999)).toBe(true);
    expect(isSmallSupportVehicle(5)).toBe(false);
    expect(ceilSupportWeight(0.980001, 4.999)).toBe(0.981);
  });

  it('measures <5 t small support composition and validation in whole kilograms with kg charge ceiling before comparing', () => {
    // MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
    // EntityWeightClass.java:76, RoundWeight.java:84-88, TestSupportVehicle.java:756-765.
    function smallSupportBreakdown(tonnage: number, fuelTonnage: number) {
      return computeVehicleWeightBreakdown(
        {
          ...createDefaultVehicleState({
            name: `Small SV ${tonnage}t`,
            tonnage,
            techBase: TechBase.INNER_SPHERE,
            motionType: GroundMotionType.WHEELED,
            unitType: UnitType.SUPPORT_VEHICLE,
          }),
          structuralTechRating: 3,
          engineTechRating: 3,
          engineType: VehicleOnlyEngineType.NONE,
          cruiseMP: 0,
          armorTonnage: 0,
          turret: null,
          secondaryTurret: null,
          equipment: [],
          powerAmpWeight: 0,
          fuelTonnage,
        },
        () => undefined,
      );
    }

    // 4.999 t wheeled tech D structure = 0.6 t, engine = 0 t.
    expect(smallSupportBreakdown(4.999, 4.399).remaining).toBe(0);
    expect(smallSupportBreakdown(4.999, 4.395).remaining).toBe(0.004);
    // Binary64 noise (+1e-12) stays 4.999 t (0 kg remaining).
    expect(smallSupportBreakdown(4.999, 4.399 + 1e-12).remaining).toBe(0);
    // Sub-kg exact 4.9984 -> ceilSupportWeight = 4.999 (0 kg remaining).
    expect(smallSupportBreakdown(4.999, 4.3984).remaining).toBe(0);
    // Sub-kg exact 4.9994 (+400 g) -> ceilSupportWeight = 5.000 (-1 kg).
    expect(smallSupportBreakdown(4.999, 4.3994).remaining).toBe(-0.001);
    // +1 kg and +5 kg over 4.999 t.
    expect(smallSupportBreakdown(4.999, 4.4).remaining).toBe(-0.001);
    expect(smallSupportBreakdown(4.999, 4.404).remaining).toBe(-0.005);

    // Validation applies kg charge ceiling before comparing, without double ceiling.
    const smallValidation = (tonnage: number, totalWeight: number) =>
      validateVehicleConstruction(
        makeValidationInput({
          unitType: UnitType.SUPPORT_VEHICLE,
          tonnage,
          motionType: GroundMotionType.WHEELED,
          engineType: EngineType.ICE,
          cruiseMP: 0,
          turretType: TurretType.NONE,
          turretEquipmentWeight: 0,
          turretStructureWeight: 0,
          totalWeight,
        }),
      ).errors.filter((e) => e.ruleId === 'VAL-VEHICLE-WEIGHT');

    expect(smallValidation(4.999, 4.999)).toEqual([]);
    expect(smallValidation(4.999, 4.9984)).toEqual([]);
    expect(smallValidation(4.999, 4.999 + 1e-12)).toEqual([]);
    expect(smallValidation(4.999, 4.9994)).toEqual([
      {
        ruleId: 'VAL-VEHICLE-WEIGHT',
        message: 'Total weight (5,000 kg) exceeds tonnage (4,999 kg)',
      },
    ]);
    expect(smallValidation(4.999, 5)).toEqual([
      {
        ruleId: 'VAL-VEHICLE-WEIGHT',
        message: 'Total weight (5,000 kg) exceeds tonnage (4,999 kg)',
      },
    ]);
    expect(smallValidation(4.999, 5.004)).toEqual([
      {
        ruleId: 'VAL-VEHICLE-WEIGHT',
        message: 'Total weight (5,004 kg) exceeds tonnage (4,999 kg)',
      },
    ]);
    // Digit-independent +1 kg checks on 4.054 t and 2.263 t.
    expect(smallValidation(4.054, 4.054)).toEqual([]);
    expect(smallValidation(4.054, 4.055)).toEqual([
      {
        ruleId: 'VAL-VEHICLE-WEIGHT',
        message: 'Total weight (4,055 kg) exceeds tonnage (4,054 kg)',
      },
    ]);
    expect(smallValidation(2.263, 2.263)).toEqual([]);
    expect(smallValidation(2.263, 2.264)).toEqual([
      {
        ruleId: 'VAL-VEHICLE-WEIGHT',
        message: 'Total weight (2,264 kg) exceeds tonnage (2,263 kg)',
      },
    ]);
    // Control: 5 t medium support stays on 0.01 t (no kg ceil, no broad change).
    expect(smallSupportBreakdown(5, 4.004).remaining).toBe(0);
    expect(smallSupportBreakdown(5, 4.005).remaining).toBe(-0.01);
    expect(smallValidation(5, 5.004)).toEqual([]);
    expect(smallValidation(5, 5.005)).toEqual([
      {
        ruleId: 'VAL-VEHICLE-WEIGHT',
        message: 'Total weight (5.01t) exceeds tonnage (5t)',
      },
    ]);
  });
});
