/**
 * Support vehicle live editor weight composition, mounted turret/power-amp rules,
 * fuel & transport controls, and validation tests (Issue 2).
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` `goalPins.megamek`
 * `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `EntityWeightClass.java:76`: `LESS_THAN_5` (< 5 t raw threshold; 4.999 t is small).
 * - `TestTank.java:198-203,858-865`: support turrets < 5 t ceil to `Ceil.KILO`; >= 5 t `Ceil.HALF_TON`.
 * - `TestSupportVehicle.java:871-875` & `TestTank.java:740-742`: small support vehicles (< 5 t) require 0 t power amps.
 * - `TestSupportVehicle.java:773-774,798-804`: `calculateWeightExact() = super.calculateWeightExact() + getFuelTonnage()`.
 * - `TestSupportVehicle.java:818-834`: `getWeightControls() = getWeightCrewAccommodations()` (quarters/seats, nearest kg).
 * - `TestEntity.java:1995-2003`: carrying space excludes quarters (`!bay.isQuarters()`).
 *
 * The cases that edit a real vehicle store are in
 * `src/stores/__tests__/useVehicleStore.supportEditorWeight.test.ts`.
 */

import { EngineType } from '@/types/construction/EngineType';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { createDefaultVehicleState } from '@/unit-editor/vehicleState';
import {
  SMALL_LASER_A,
  SMALL_LASER_B,
  SUPPORT_LASER,
  makeCatalogResolver,
} from '@/utils/construction/vehicle/__tests__/supportEditorWeight.test-helpers';

import {
  computeVehicleWeightBreakdown,
  computeVehicleWeightFigures,
  type VehicleWeightState,
} from '../weightComposition';

describe('Small support vehicle (< 5 t) live editor turret, power amp, fuel and controls', () => {
  it('rounds a small support turret to the kg without IEEE-754 overshoot, and its second turret to the half ton', () => {
    const state: VehicleWeightState = {
      ...createDefaultVehicleState({
        name: 'Dual Small SV',
        tonnage: 4.999,
        techBase: TechBase.INNER_SPHERE,
        motionType: GroundMotionType.WHEELED,
        unitType: UnitType.SUPPORT_VEHICLE,
      }),
      engineType: EngineType.ICE,
      armorTonnage: 0,
      turret: { type: TurretType.DUAL, rotationArc: 360 },
      secondaryTurret: { type: TurretType.SINGLE, rotationArc: 360 },
      equipment: [
        {
          id: 'p1',
          equipmentId: SMALL_LASER_A.id,
          name: SMALL_LASER_A.name,
          location: VehicleLocation.TURRET,
          isTurretMounted: true,
          isRearMounted: false,
          isSponsonMounted: false,
        },
        {
          id: 'p2',
          equipmentId: SMALL_LASER_B.id,
          name: SMALL_LASER_B.name,
          location: VehicleLocation.TURRET,
          isTurretMounted: true,
          isRearMounted: false,
          isSponsonMounted: false,
        },
        {
          id: 's1',
          equipmentId: SUPPORT_LASER.id,
          name: SUPPORT_LASER.name,
          location: VehicleLocation.TURRET_2,
          isTurretMounted: true,
          isRearMounted: false,
          isSponsonMounted: false,
        },
      ],
    };
    const figures = computeVehicleWeightFigures(
      state,
      makeCatalogResolver([SMALL_LASER_A, SMALL_LASER_B, SUPPORT_LASER]),
    );
    // 0.1 + 0.2 = 0.30000000000000004 -> 10% = 0.030 t (NOT 0.031 t, NOT 0.5 t).
    // The second turret is charged in half tons (TestTank.java:210-226).
    expect(figures.turret).toBe(0.03);
    expect(figures.secondaryTurret).toBe(0.5);
    expect(figures.powerAmplifiers).toBe(0);
  });
});

describe('Combat vehicle controls remain unmodified and fail-closed completeness holds', () => {
  it('fails closed without pretend completeness on invalid fuel, unresolved/malformed transporters, and omni small support turrets', () => {
    const baseSv = createDefaultVehicleState({
      name: 'Invalid SV',
      tonnage: 4.999,
      techBase: TechBase.INNER_SPHERE,
      motionType: GroundMotionType.WHEELED,
      unitType: UnitType.SUPPORT_VEHICLE,
    });

    for (const fuelTonnage of [Number.NaN, -0.5, Number.POSITIVE_INFINITY]) {
      const badFuel = computeVehicleWeightBreakdown(
        { ...baseSv, fuelTonnage },
        () => undefined,
      );
      expect(badFuel.fuel).toBeNull();
      expect(badFuel.exact).toBeNull();
      expect(badFuel.remaining).toBeNull();
      expect(badFuel.isComplete).toBe(false);
      expect(badFuel.issues).toContain('Fuel mass is unresolved or invalid');
    }

    const unknownTransporter = computeVehicleWeightBreakdown(
      { ...baseSv, transporters: ['unknownquarters:2'] },
      () => undefined,
    );
    expect(unknownTransporter.controls).toBeNull();
    expect(unknownTransporter.carryingSpace).toBeNull();
    expect(unknownTransporter.exact).toBeNull();
    expect(unknownTransporter.remaining).toBeNull();
    expect(unknownTransporter.isComplete).toBe(false);

    const malformedTransporter = computeVehicleWeightBreakdown(
      { ...baseSv, transporters: ['standardseats:-1'] },
      () => undefined,
    );
    expect(malformedTransporter.controls).toBeNull();
    expect(malformedTransporter.carryingSpace).toBeNull();
    expect(malformedTransporter.exact).toBeNull();
    expect(malformedTransporter.remaining).toBeNull();
    expect(malformedTransporter.isComplete).toBe(false);
    expect(malformedTransporter.issues.length).toBeGreaterThan(0);

    const omniSmallSv = computeVehicleWeightBreakdown(
      {
        ...baseSv,
        isOmni: true,
        turret: { type: TurretType.SINGLE, rotationArc: 360 },
        equipment: [
          {
            id: 'eq-1',
            equipmentId: SUPPORT_LASER.id,
            name: SUPPORT_LASER.name,
            location: VehicleLocation.TURRET,
            isTurretMounted: true,
            isRearMounted: false,
            isSponsonMounted: false,
          },
        ],
      },
      makeCatalogResolver([SUPPORT_LASER]),
    );
    expect(omniSmallSv.turret).toBeNull();
    expect(omniSmallSv.exact).toBeNull();
    expect(omniSmallSv.isComplete).toBe(false);
  });
});
