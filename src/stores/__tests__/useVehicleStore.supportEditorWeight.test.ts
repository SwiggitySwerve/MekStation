/**
 * The support vehicle weight cases of the engine's `supportEditorWeight.test.ts`
 * that edit a real vehicle store; its header lists the pinned MegaMek rules.
 */

import { createVehicleStore } from '@/stores/useVehicleStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import {
  MEDIUM_LASER,
  SUPPORT_LASER,
  makeCatalogResolver,
} from '@/utils/construction/vehicle/__tests__/supportEditorWeight.test-helpers';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';
import { computeSupportVehicleWeight } from '@/utils/construction/vehicle/supportWeight';
import { validateVehicleConstruction } from '@/utils/construction/vehicle/vehicleValidation';
import {
  computeVehicleWeightBreakdown,
  computeVehicleWeightFigures,
} from '@/utils/construction/vehicle/weightComposition';

describe('Small support vehicle (< 5 t) live editor turret, power amp, fuel and controls', () => {
  it('uses kg turret rounding, 0 t power amps, real fuel, and transport controls at raw 4.999 t', () => {
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Small Support Scout',
        tonnage: 4.999,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      structuralTechRating: 3,
      engineTechRating: 3,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      armorTonnage: 0.5,
      armorType: ArmorTypeEnum.STANDARD,
      powerAmpWeight: 0,
    });

    // Apply real store edits.
    store.getState().setTurretType(TurretType.SINGLE);
    store.getState().addEquipment(SUPPORT_LASER, VehicleLocation.TURRET, true);
    store.getState().setFuelTonnage(0.21);
    store
      .getState()
      .setTransporters(['standardseats:1', 'cargobay:0.5:1:1::-1:0']);
    store.getState().derivePowerAmpWeight([SUPPORT_LASER]);

    const state = store.getState();
    expect(state.powerAmpWeight).toBe(0);

    const resolve = makeCatalogResolver([SUPPORT_LASER]);
    const figures = computeVehicleWeightFigures(state, resolve);

    // Turret 10% of 0.015 t -> 0.0015 t -> ceil kg = 0.002 t (not 0.5 t).
    expect(figures.turret).toBe(0.002);
    expect(figures.primarySummary.required).toBe(0.002);
    // Small support vehicle (< 5 t) requires 0 t power amps even with ICE + laser.
    expect(figures.powerAmplifiers).toBe(0);
    expect(figures.heatSinks).toBe(0);
    // Quarters/seats are controls (0.075 t), cargo bay is carryingSpace (0.5 t), fuel is 0.21 t.
    expect(figures.controls).toBe(0.075);
    expect(figures.carryingSpace).toBe(0.5);
    expect(figures.fuel).toBe(0.21);
    expect(figures.isComplete).toBe(true);
    expect(figures.issues).toEqual([]);

    // Raw exact sum includes each selected part once without intermediate rounding.
    const expectedExact =
      figures.engine +
      figures.structure +
      figures.armor +
      figures.equipment! +
      figures.turret! +
      figures.secondaryTurret! +
      figures.powerAmplifiers! +
      figures.heatSinks! +
      figures.controls! +
      figures.carryingSpace! +
      figures.fuel!;
    expect(figures.exact).toBeCloseTo(expectedExact, 12);
    // Small support (< 5 t) measures finished capacity in whole kilograms: 4,999 - 2,277 = 2,722 kg.
    expect(figures.remaining).toBe(2.722);

    // Validation passes with kg turret weight and 0 t power amps.
    const validation = validateVehicleConstruction({
      unitType: UnitType.SUPPORT_VEHICLE,
      tonnage: 4.999,
      motionType: GroundMotionType.WHEELED,
      engineType: EngineType.ICE,
      engineTechRating: 3,
      cruiseMP: 4,
      turretType: TurretType.SINGLE,
      turretEquipmentWeight: figures.turretEquipment,
      turretStructureWeight: figures.turret,
      secondaryTurretType: TurretType.NONE,
      secondaryTurretEquipmentWeight: 0,
      secondaryTurretStructureWeight: 0,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4, Turret: 4 },
      energyWeaponWeight: figures.energyWeapons,
      powerAmpWeight: figures.powerAmplifiers,
      structureType: VehicleStructureType.STANDARD,
      totalWeight: figures.exact,
      weightCalculationComplete: figures.isComplete,
    });
    expect(validation.errors).toEqual([]);
    expect(validation.isComplete).toBe(true);
    expect(validation.isValid).toBe(true);
  });

  it('rejects half-ton turret mismatch on small support while keeping >= 5 t threshold at half-ton + power amp', () => {
    // 4.999 t: stale 0.5 t turret weight is rejected.
    const smallBadTurret = validateVehicleConstruction({
      unitType: UnitType.SUPPORT_VEHICLE,
      tonnage: 4.999,
      motionType: GroundMotionType.WHEELED,
      engineType: EngineType.ICE,
      engineTechRating: 3,
      cruiseMP: 4,
      turretType: TurretType.SINGLE,
      turretEquipmentWeight: 0.015,
      turretStructureWeight: 0.5,
      secondaryTurretType: TurretType.NONE,
      secondaryTurretEquipmentWeight: 0,
      secondaryTurretStructureWeight: 0,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4, Turret: 4 },
      energyWeaponWeight: 0.015,
      powerAmpWeight: 0,
      structureType: VehicleStructureType.STANDARD,
      totalWeight: 2,
    });
    expect(smallBadTurret.errors.map((e) => e.ruleId)).toEqual([
      'VAL-VEHICLE-TURRET',
    ]);

    // 4.999 t: 0.25 t turret equipment needs 0.025 t -> 0.03 t at local 0.01 t decision boundary, so 0 t fails.
    const smallMissingTurret = validateVehicleConstruction({
      unitType: UnitType.SUPPORT_VEHICLE,
      tonnage: 4.999,
      motionType: GroundMotionType.WHEELED,
      engineType: EngineType.ICE,
      engineTechRating: 3,
      cruiseMP: 4,
      turretType: TurretType.SINGLE,
      turretEquipmentWeight: 0.25,
      turretStructureWeight: 0,
      secondaryTurretType: TurretType.NONE,
      secondaryTurretEquipmentWeight: 0,
      secondaryTurretStructureWeight: 0,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4, Turret: 4 },
      energyWeaponWeight: 0.25,
      powerAmpWeight: 0,
      structureType: VehicleStructureType.STANDARD,
      totalWeight: 2,
    });
    expect(smallMissingTurret.errors.map((e) => e.ruleId)).toEqual([
      'VAL-VEHICLE-TURRET',
    ]);

    // Exact 5.0 t boundary is MEDIUM support: half-ton turret + power amp required.
    const boundaryStore = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Boundary 5t SV',
        tonnage: 5,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      engineType: EngineType.ICE,
      armorTonnage: 0,
    });
    boundaryStore.getState().setTurretType(TurretType.SINGLE);
    boundaryStore
      .getState()
      .addEquipment(SUPPORT_LASER, VehicleLocation.TURRET, true);
    boundaryStore.getState().derivePowerAmpWeight([SUPPORT_LASER]);
    expect(boundaryStore.getState().powerAmpWeight).toBe(0.5);

    const boundaryBreakdown = computeVehicleWeightBreakdown(
      boundaryStore.getState(),
      makeCatalogResolver([SUPPORT_LASER]),
    );
    expect(boundaryBreakdown.turret).toBe(0.5);
    expect(boundaryBreakdown.powerAmplifiers).toBe(0.5);

    const boundaryVal = validateVehicleConstruction({
      unitType: UnitType.SUPPORT_VEHICLE,
      tonnage: 5,
      motionType: GroundMotionType.WHEELED,
      engineType: EngineType.ICE,
      engineTechRating: 3,
      cruiseMP: 4,
      turretType: TurretType.SINGLE,
      turretEquipmentWeight: 0.015,
      turretStructureWeight: 0.002,
      secondaryTurretType: TurretType.NONE,
      secondaryTurretEquipmentWeight: 0,
      secondaryTurretStructureWeight: 0,
      armorType: ArmorTypeEnum.STANDARD,
      armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4, Turret: 4 },
      energyWeaponWeight: 0.015,
      powerAmpWeight: 0,
      structureType: VehicleStructureType.STANDARD,
      totalWeight: 3,
    });
    expect(boundaryVal.errors.map((e) => e.ruleId)).toEqual([
      'VAL-VEHICLE-TURRET',
      'VAL-VEHICLE-POWER-AMP',
    ]);
  });
});

describe('Medium support vehicle (20 t) fuel and transport controls parity with supportWeight', () => {
  it('agrees with computeSupportVehicleWeight on controls, carryingSpace, fuel and raw exact sum', () => {
    const sv20Weight = computeSupportVehicleWeight({
      tonnage: 20,
      motionType: GroundMotionType.WHEELED,
      structuralTechRating: 3,
      engineRating: 0,
      engineType: 1, // BLK ICE
      engineTechRating: 3,
      movement: { cruiseMP: 4 },
      armorType: 45, // BAR 4
      totalArmorPoints: 38,
      barRating: 4,
      armorTechRating: 3,
      fuelTonnage: 1.0,
      equipment: [],
      transporters: ['standardseats:1', 'cargobay:10:1'],
      techBase: TechBase.INNER_SPHERE,
      metadata: { year: 3060 },
    });

    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Medium ICE Support',
        tonnage: 20,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      structuralTechRating: 3,
      engineTechRating: 3,
      engineType: EngineType.ICE,
      cruiseMP: 4,
      armorTonnage: sv20Weight.armor,
      armorType: ArmorTypeEnum.STANDARD,
      powerAmpWeight: 0,
    });
    store.getState().setFuelTonnage(1.0);
    store.getState().setTransporters(['standardseats:1', 'cargobay:10:1']);

    const editor = computeVehicleWeightBreakdown(
      store.getState(),
      () => undefined,
    );
    expect(editor.structure).toBe(sv20Weight.structure);
    expect(editor.engine).toBe(sv20Weight.engine);
    expect(editor.armor).toBe(sv20Weight.armor);
    expect(editor.controls).toBe(0.075);
    expect(editor.controls).toBe(sv20Weight.controls);
    expect(editor.carryingSpace).toBe(10);
    expect(editor.carryingSpace).toBe(sv20Weight.carryingSpace);
    expect(editor.fuel).toBe(1.0);
    expect(editor.fuel).toBe(sv20Weight.fuel);
    expect(editor.exact).toBeCloseTo(sv20Weight.exact, 12);
    expect(editor.exact).toBeCloseTo(19.575, 12);
    expect(editor.remaining).toBe(0.42);
    expect(editor.isComplete).toBe(true);

    // Editing transporters and fuel includes each part exactly once (no double counting).
    store
      .getState()
      .setTransporters([
        'standardseats:1',
        'pillionseats:4',
        'crewquarters:2.0:0:1',
        'cargobay:10:1',
      ]);
    store.getState().setFuelTonnage(1.25);
    const edited = computeVehicleWeightBreakdown(
      store.getState(),
      () => undefined,
    );
    expect(edited.controls).toBeCloseTo(2.175, 12);
    expect(edited.carryingSpace).toBe(10);
    expect(edited.fuel).toBe(1.25);
    expect(edited.exact).toBeCloseTo(19.575 + 2.1 + 0.25, 12);

    // Adding a 1 t turret laser on a 20 t Medium ICE SV still charges 0.5 t turret + 0.5 t amp + 3 t heat sinks.
    store.getState().setTurretType(TurretType.SINGLE);
    store.getState().addEquipment(MEDIUM_LASER, VehicleLocation.TURRET, true);
    const armed = computeVehicleWeightBreakdown(
      store.getState(),
      makeCatalogResolver([MEDIUM_LASER]),
    );
    expect(armed.turret).toBe(0.5);
    expect(armed.powerAmplifiers).toBe(0.5);
    expect(armed.heatSinks).toBe(3);
  });
});

describe('Combat vehicle controls remain unmodified and fail-closed completeness holds', () => {
  it('keeps combat vehicle 5% controls, ignores quarters in controls and ignores fuelTonnage', () => {
    const store = createVehicleStore({
      ...createDefaultVehicleState({
        name: 'Combat Control Baseline',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.TRACKED,
        unitType: UnitType.VEHICLE,
      }),
      engineRating: 200,
      engineType: EngineType.ICE,
      armorTonnage: 0,
    });
    store.getState().setTurretType(TurretType.SINGLE);
    store.getState().addEquipment(MEDIUM_LASER, VehicleLocation.TURRET, true);
    store
      .getState()
      .setTransporters([
        'troopspace:3.0',
        'cargobay:2.0:0:1',
        'crewquarters:7.0:0:2',
      ]);
    store.getState().setFuelTonnage(4.5);

    const breakdown = computeVehicleWeightBreakdown(
      store.getState(),
      makeCatalogResolver([MEDIUM_LASER]),
    );
    // Combat vehicle: 5% controls (2.5 t), carryingSpace = non-quarters only (5 t), no fuel added.
    expect(breakdown.controls).toBe(2.5);
    expect(breakdown.carryingSpace).toBe(5);
    expect(breakdown.fuel).toBeUndefined();
    expect(breakdown.turret).toBe(0.5);
    expect(breakdown.powerAmplifiers).toBe(0.5);
    expect(breakdown.exact).toBeCloseTo(
      breakdown.engine +
        breakdown.structure +
        breakdown.controls! +
        breakdown.lift +
        breakdown.armor +
        breakdown.equipment! +
        breakdown.turret! +
        breakdown.powerAmplifiers! +
        breakdown.heatSinks! +
        breakdown.carryingSpace!,
      12,
    );
  });
});
