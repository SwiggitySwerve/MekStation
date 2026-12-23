/**
 * Narrow tests for support-vehicle validation metadata (F8a) and small-support
 * turret minimum checking (F4d turret check only) in `vehicleValidation.ts`.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `units/EntityWeightClass.java:76,80-97`: `LESS_THAN_5` (< 5 t raw threshold; 4.999 t is small).
 * - `verifier/TestSupportVehicle.java:90-121,258-294,539-545,756-796`: support structure base
 *   multiplier × tech-rating multiplier × chassis-mod multipliers, rounded via `ceilWeight`
 *   (gram-truncated kg ceiling < 5 t; half-ton ceiling >= 5 t).
 * - `verifier/TestSupportVehicle.java:818-834` & `verifier/TestEntity.java:1995-2003`: support
 *   `getWeightControls()` is `getWeightCrewAccommodations()` (quarters/seats rounded to nearest kg;
 *   cargo bays excluded), never the combat 5% control proxy; `TestSupportVehicle.java:837-839`
 *   has no lifting weight (`lift = 0`).
 * - `verifier/TestTank.java:198-203,858-865`, `verifier/TestSupportVehicle.java:841-855`,
 *   `verifier/Ceil.java:42`, `util/RoundWeight.java:58,62-68,92-96,118-121`: small support
 *   vehicle (< 5 t) turret mechanism components round up to the kilogram (`0.001 t`) with
 *   gram truncation before any overall two-decimal completed-allocation comparison.
 */

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';

import { projectEditorVehicleSourceRuleInput } from '../editorSourceRules';
import { VehicleStructureType } from '../structure';
import { computeSupportTransportWeights } from '../supportTransport';
import { computeSupportStructureWeight } from '../supportWeight';
import {
  validateVehicleConstruction,
  type VehicleValidationInput,
} from '../vehicleValidation';

function makeSupportInput(
  overrides: Partial<VehicleValidationInput> = {},
): VehicleValidationInput {
  return {
    unitType: UnitType.SUPPORT_VEHICLE,
    tonnage: 10,
    motionType: GroundMotionType.WHEELED,
    engineType: EngineType.ICE,
    engineTechRating: 3,
    cruiseMP: 4,
    turretType: TurretType.NONE,
    turretEquipmentWeight: 0,
    turretStructureWeight: 0,
    secondaryTurretType: TurretType.NONE,
    secondaryTurretEquipmentWeight: 0,
    secondaryTurretStructureWeight: 0,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4 },
    energyWeaponWeight: 0,
    powerAmpWeight: 0,
    structureType: VehicleStructureType.STANDARD,
    totalWeight: 5,
    ...overrides,
  };
}

describe('F8a: support vehicle computedWeights delegate to shared support owners', () => {
  it('reports support structure from computeSupportStructureWeight across tech ratings, sizes, and chassis mods', () => {
    // 10 t Wheeled Medium SV, omitted structuralTechRating -> owner default Tech D (1.0): 10 * 0.15 = 1.5 t (not combat 1.0 t).
    const techD = validateVehicleConstruction(makeSupportInput());
    expect(techD.computedWeights.structure).toBe(
      computeSupportStructureWeight({
        tonnage: 10,
        motionType: GroundMotionType.WHEELED,
        equipment: [],
      }),
    );
    expect(techD.computedWeights.structure).toBe(1.5);

    // 10 t Wheeled Medium SV, Tech C (index 2, 1.15x): ceilHalf(10 * 0.15 * 1.15 = 1.725) = 2.0 t.
    const techC = validateVehicleConstruction(
      makeSupportInput({ structuralTechRating: 2 }),
    );
    expect(techC.computedWeights.structure).toBe(
      computeSupportStructureWeight({
        tonnage: 10,
        motionType: GroundMotionType.WHEELED,
        structuralTechRating: 2,
        equipment: [],
      }),
    );
    expect(techC.computedWeights.structure).toBe(2);

    // 4.999 t Small SV stays below 5 t (kg structure ceiling, not combat 0.5 t).
    const smallTracked = validateVehicleConstruction(
      makeSupportInput({
        tonnage: 4.999,
        motionType: GroundMotionType.TRACKED,
        structuralTechRating: 2,
        totalWeight: 3,
      }),
    );
    expect(smallTracked.computedWeights.structure).toBe(
      computeSupportStructureWeight({
        tonnage: 4.999,
        motionType: GroundMotionType.TRACKED,
        structuralTechRating: 2,
        equipment: [],
      }),
    );
    expect(smallTracked.computedWeights.structure).toBe(0.748);

    // Chassis mods in direct `equipment` multiply support structure via the shared owner.
    const armored = validateVehicleConstruction(
      makeSupportInput({
        tonnage: 10,
        motionType: GroundMotionType.WHEELED,
        structuralTechRating: 3,
        equipment: [{ equipmentId: 'Armored Chassis Mod' }],
      }),
    );
    expect(armored.computedWeights.structure).toBe(2.5);

    // Falls back to `sourceRules.equipment` when direct `equipment` is omitted (status bar path).
    const baseState = createDefaultVehicleState({
      name: 'Source-Rules Mod SV',
      tonnage: 10,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.WHEELED,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    const viaSourceRules = validateVehicleConstruction(
      makeSupportInput({
        sourceRules: projectEditorVehicleSourceRuleInput({
          ...baseState,
          equipment: [
            {
              equipmentId: 'Armored Chassis Mod',
              location: VehicleLocation.BODY,
            },
          ],
          armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4 },
        }),
      }),
    );
    expect(viaSourceRules.computedWeights.structure).toBe(2.5);
  });

  it('reports support controls from computeSupportTransportWeights (crew accommodations, never combat 5% proxy) and lift = 0', () => {
    // No quarters/seats -> controls = 0 (NOT combat 5% = 0.5 t), lift = 0.
    const bare = validateVehicleConstruction(
      makeSupportInput({
        tonnage: 10,
        motionType: GroundMotionType.HOVER,
      }),
    );
    expect(bare.computedWeights.controls).toBe(0);
    expect(bare.computedWeights.lift).toBe(0);

    // Seats + quarters counted in controls; cargo bay excluded from controls.
    const transporters = [
      'standardseats:1',
      'pillionseats:4',
      'crewquarters:2.0:0:1',
      'cargobay:10:1',
    ];
    const expectedTransport = computeSupportTransportWeights(
      transporters,
      false,
    );
    const withSeats = validateVehicleConstruction(
      makeSupportInput({
        tonnage: 20,
        motionType: GroundMotionType.WHEELED,
        transporters,
        techBase: TechBase.INNER_SPHERE,
        totalWeight: 10,
      }),
    );
    expect(withSeats.computedWeights.controls).toBe(expectedTransport.controls);
    expect(withSeats.computedWeights.controls).toBe(2.175);
    expect(withSeats.computedWeights.lift).toBe(0);

    // Falls back to `sourceRules.transporters` when direct `transporters` is omitted.
    const baseState = createDefaultVehicleState({
      name: 'Source-Rules Seats SV',
      tonnage: 20,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.WHEELED,
      unitType: UnitType.SUPPORT_VEHICLE,
    });
    const viaSourceRules = validateVehicleConstruction(
      makeSupportInput({
        tonnage: 20,
        totalWeight: 10,
        sourceRules: projectEditorVehicleSourceRuleInput({
          ...baseState,
          transporters: ['standardseats:2', 'cargobay:5:1'],
          armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4 },
        }),
      }),
    );
    expect(viaSourceRules.computedWeights.controls).toBe(0.15);
    expect(viaSourceRules.computedWeights.lift).toBe(0);
  });

  it('fails closed on malformed or unresolved support transporters without fabricating zero controls', () => {
    for (const badTransporters of [
      ['standardseats:-1'],
      ['unknownquarters:2'],
    ]) {
      const result = validateVehicleConstruction(
        makeSupportInput({ transporters: badTransporters }),
      );
      expect(Number.isNaN(result.computedWeights.controls)).toBe(true);
      expect(result.isComplete).toBe(false);
      expect(result.isValid).toBe(false);
    }
  });

  it('preserves combat vehicle structure, 5% controls, and hover lift unchanged', () => {
    const combat = validateVehicleConstruction({
      unitType: UnitType.VEHICLE,
      tonnage: 50,
      motionType: GroundMotionType.HOVER,
      engineType: EngineType.STANDARD,
      cruiseMP: 4,
      turretType: TurretType.NONE,
      turretEquipmentWeight: 0,
      turretStructureWeight: 0,
      secondaryTurretType: TurretType.NONE,
      secondaryTurretEquipmentWeight: 0,
      secondaryTurretStructureWeight: 0,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: { Front: 10, Left: 10, Right: 10, Rear: 10 },
      energyWeaponWeight: 0,
      powerAmpWeight: 0,
      structureType: VehicleStructureType.STANDARD,
      transporters: ['crewquarters:7.0:0:2'],
      totalWeight: 30,
    });
    expect(combat.computedWeights).toMatchObject({
      structure: 5,
      controls: 2.5,
      lift: 5,
    });
    expect(combat.isComplete).toBe(true);
    expect(combat.isValid).toBe(true);
  });
});

describe('F4d turret minimum check: small support (< 5 t) uses native kg rule before overall 0.01 t comparison', () => {
  function smallSupportTurretInput(
    overrides: Partial<VehicleValidationInput> = {},
  ): VehicleValidationInput {
    return makeSupportInput({
      tonnage: 4.999,
      motionType: GroundMotionType.WHEELED,
      turretType: TurretType.SINGLE,
      turretEquipmentWeight: 0.02,
      turretStructureWeight: 0.002,
      armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4, Turret: 4 },
      totalWeight: 2,
      ...overrides,
    });
  }

  it.each([
    [0.005, '1 kg'],
    [0.015, '2 kg'],
    [0.02, '2 kg'],
    [0.04, '4 kg'],
    [0.05, '5 kg'],
  ])(
    'rejects missing 0 t turret mechanism on 4.999 t SV when %s t equipment requires %s',
    (equipmentWeight, expectedLabel) => {
      const result = validateVehicleConstruction(
        smallSupportTurretInput({
          turretEquipmentWeight: equipmentWeight,
          turretStructureWeight: 0,
        }),
      );
      expect(
        result.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET'),
      ).toEqual([
        {
          ruleId: 'VAL-VEHICLE-TURRET',
          message: `Turret mechanism weight should be ${expectedLabel} — found 0 kg`,
        },
      ]);
      expect(result.isValid).toBe(false);
    },
  );

  it('accepts exact kg match and sub-gram binary64 noise, and rejects 1 kg and 1 g deviations', () => {
    // Exact 2 kg match and sub-gram IEEE-754 noise pass.
    for (const declared of [0.002, 0.002 + 1e-12, 0.002 - 1e-12]) {
      const ok = validateVehicleConstruction(
        smallSupportTurretInput({
          turretEquipmentWeight: 0.02,
          turretStructureWeight: declared,
        }),
      );
      expect(
        ok.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET'),
      ).toEqual([]);
      expect(ok.isValid).toBe(true);
    }

    // Off by 1 kg (1 kg or 3 kg vs 2 kg) or 1 gram (1.999 kg or 2.001 kg vs 2 kg) or 400 g (1.6 kg vs 2 kg) all fail.
    for (const [declared, foundLabel] of [
      [0.001, '1 kg'],
      [0.003, '3 kg'],
      [0.0016, '1.6 kg'],
      [0.001999, '1.999 kg'],
      [0.002001, '2.001 kg'],
      [0.5, '500 kg'],
    ] as const) {
      const bad = validateVehicleConstruction(
        smallSupportTurretInput({
          turretEquipmentWeight: 0.02,
          turretStructureWeight: declared,
        }),
      );
      expect(
        bad.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET'),
      ).toEqual([
        {
          ruleId: 'VAL-VEHICLE-TURRET',
          message: `Turret mechanism weight should be 2 kg — found ${foundLabel}`,
        },
      ]);
      expect(bad.isValid).toBe(false);
    }
  });

  it('enforces the same native kg rule on secondary turrets of < 5 t small support vehicles', () => {
    const missingSecondary = validateVehicleConstruction(
      smallSupportTurretInput({
        turretType: TurretType.DUAL,
        turretEquipmentWeight: 0.02,
        turretStructureWeight: 0.002,
        secondaryTurretType: TurretType.SINGLE,
        secondaryTurretEquipmentWeight: 0.02,
        secondaryTurretStructureWeight: 0,
      }),
    );
    expect(
      missingSecondary.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET'),
    ).toEqual([
      {
        ruleId: 'VAL-VEHICLE-TURRET',
        message:
          'Secondary: Turret mechanism weight should be 2 kg — found 0 kg',
      },
    ]);

    const exactSecondary = validateVehicleConstruction(
      smallSupportTurretInput({
        turretType: TurretType.DUAL,
        turretEquipmentWeight: 0.02,
        turretStructureWeight: 0.002,
        secondaryTurretType: TurretType.SINGLE,
        secondaryTurretEquipmentWeight: 0.02,
        secondaryTurretStructureWeight: 0.002,
      }),
    );
    expect(
      exactSecondary.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET'),
    ).toEqual([]);
    expect(exactSecondary.isValid).toBe(true);
  });

  it('preserves zero-equipment pass, pending mass incompleteness, invalid component reporting, and >= 5 t / overall policy', () => {
    // 0 t turret equipment expects 0 kg; 0 passes and 1 kg fails.
    expect(
      validateVehicleConstruction(
        smallSupportTurretInput({
          turretEquipmentWeight: 0,
          turretStructureWeight: 0,
        }),
      ).errors.filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET'),
    ).toEqual([]);
    expect(
      validateVehicleConstruction(
        smallSupportTurretInput({
          turretEquipmentWeight: 0,
          turretStructureWeight: 0.001,
        }),
      ).errors.filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET'),
    ).toEqual([
      {
        ruleId: 'VAL-VEHICLE-TURRET',
        message: 'Turret mechanism weight should be 0 kg — found 1 kg',
      },
    ]);

    // Pending (null) turret weight stays incomplete without bogus mismatch error.
    const pending = validateVehicleConstruction(
      smallSupportTurretInput({ turretStructureWeight: null }),
    );
    expect(pending.isComplete).toBe(false);
    expect(pending.isValid).toBe(false);
    expect(pending.errors).toEqual([]);

    // Invalid component weights fail closed with VAL-VEHICLE-TURRET invalid reporting.
    for (const invalid of [Number.NaN, Number.POSITIVE_INFINITY, -0.001]) {
      const badDeclared = validateVehicleConstruction(
        smallSupportTurretInput({ turretStructureWeight: invalid }),
      );
      expect(badDeclared.isComplete).toBe(false);
      expect(badDeclared.isValid).toBe(false);
      expect(badDeclared.errors).toContainEqual({
        ruleId: 'VAL-VEHICLE-TURRET',
        message: 'Turret mass is incomplete or invalid',
      });

      const badEquip = validateVehicleConstruction(
        smallSupportTurretInput({ turretEquipmentWeight: invalid }),
      );
      expect(badEquip.isComplete).toBe(false);
      expect(badEquip.isValid).toBe(false);
      expect(
        badEquip.errors.some(
          (e) =>
            e.ruleId === 'VAL-VEHICLE-TURRET' &&
            /incomplete or invalid/i.test(e.message),
        ),
      ).toBe(true);
    }

    // Exact 5.0 t Medium SV keeps half-ton turret + hundredths comparison policy.
    const at5t = validateVehicleConstruction(
      smallSupportTurretInput({
        tonnage: 5,
        turretEquipmentWeight: 0.02,
        turretStructureWeight: 0.002,
        totalWeight: 3,
      }),
    );
    expect(
      at5t.errors.filter((e) => e.ruleId === 'VAL-VEHICLE-TURRET'),
    ).toEqual([
      {
        ruleId: 'VAL-VEHICLE-TURRET',
        message: 'Turret mechanism weight should be 0.5t — found 0t',
      },
    ]);

    // Completed local overall balance/allowance on 50 t SV keeps 0.01 t policy untouched.
    expect(
      validateVehicleConstruction(
        makeSupportInput({ tonnage: 50, totalWeight: 50.004 }),
      ).errors.filter((e) => e.ruleId === 'VAL-VEHICLE-WEIGHT'),
    ).toEqual([]);
    expect(
      validateVehicleConstruction(
        makeSupportInput({ tonnage: 50, totalWeight: 50.005 }),
      ).errors.filter((e) => e.ruleId === 'VAL-VEHICLE-WEIGHT'),
    ).toEqual([
      {
        ruleId: 'VAL-VEHICLE-WEIGHT',
        message: 'Total weight (50.01t) exceeds tonnage (50t)',
      },
    ]);
  });
});
