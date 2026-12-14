/**
 * SupportVehicleUnitHandler Tests
 *
 * Tests for Support Vehicle BLK parsing, validation, and calculations
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md
 */

import { barArmorTypeCode } from '@/types/construction/SupportArmorCodes';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase, RulesLevel, WeightClass } from '@/types/enums';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';

import {
  SupportVehicleUnitHandler,
  createSupportVehicleHandler,
} from '../SupportVehicleUnitHandler';
// ============================================================================
import {
  createMockBlkDocument,
  createSmallSupportVehicleDocument,
  createMediumSupportVehicleDocument,
  createLargeSupportVehicleDocument,
  createHoverSupportVehicleDocument,
  createVTOLSupportVehicleDocument,
  createNavalSupportVehicleDocument,
  createHydrofoilSupportVehicleDocument,
  createSubmarineSupportVehicleDocument,
  createWiGESupportVehicleDocument,
  createRailSupportVehicleDocument,
  createMaglevSupportVehicleDocument,
  createClanSupportVehicleDocument,
  createStationarySupportVehicleDocument,
  createMultiLocationEquipmentDocument,
} from './SupportVehicleUnitHandler.test-helpers';

describe('SupportVehicleUnitHandler', () => {
  let handler: SupportVehicleUnitHandler;

  beforeEach(() => {
    handler = createSupportVehicleHandler();
  });

  // ==========================================================================
  // Constructor and Properties
  // ==========================================================================

  describe('validate - tonnage rules', () => {
    it('should pass validation for valid small support vehicle', () => {
      // Small support vehicle with armor within limits
      const doc = createMockBlkDocument({
        name: 'Small Cart',
        tonnage: 5,
        cruiseMP: 4,
        motionType: 'Wheeled',
        armor: [2, 1, 1, 1], // Total: 5, well within max
        equipmentByLocation: {},
        rawTags: { bar: '5' }, // Max armor = floor(5 * 3.5 * 0.5) = 8
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(true);
    });

    it('should pass validation for valid medium support vehicle', () => {
      const doc = createMediumSupportVehicleDocument();
      // Supply a real armor rating (F = 5). The legacy mock uses 6, beyond A-F.
      const result = handler.parse({
        ...doc,
        rawTags: { ...doc.rawTags, armortechrating: '5' },
      });
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(true);
    });

    it('should pass validation for valid large support vehicle', () => {
      const doc = createLargeSupportVehicleDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(true);
    });

    it('should fail validation for a wheeled support vehicle over 160 tons', () => {
      const doc = createMockBlkDocument({ tonnage: 161 });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(false);
      expect(validation.errors).toContain(
        'Wheeled support vehicles cannot exceed 160 tons',
      );
    });

    // SVType maximum by movement mode (TestSupportVehicle.java:87-107): the
    // Adelante train is a 600 t rail LargeSupportTank.
    it.each([
      ['Rail', 600, true],
      ['Rail', 601, false],
      ['Maglev', 600, true],
      ['Naval', 300, true],
      ['Tracked', 200, true],
      ['Tracked', 201, false],
      ['Hover', 101, false],
    ])(
      'a %s LargeSupportTank at %d t is valid: %s',
      (motionType, tonnage, ok) => {
        const doc = createRailSupportVehicleDocument();
        const result = handler.parse({
          ...doc,
          unitType: 'LargeSupportTank',
          motionType,
          tonnage,
          armor: [10, 10, 10, 10, 10, 10],
        });
        if (!result.success) throw new Error('parse failed');

        const errors = handler.validate(result.data.unit).errors;
        expect(errors.some((e) => e.includes('cannot exceed'))).toBe(!ok);
      },
    );
  });

  describe('validate - BAR rating rules', () => {
    // MegaMek 48fcb2f64 BLKFile.java:501-513, TestSupportVehicle.java:1057-1075.
    it.each([2, 5, 10])(
      'loads BAR %i as its material when no armor code is given',
      (barRating) => {
        const result = handler.parse(
          createMockBlkDocument({
            armor: [2, 2, 2, 2],
            rawTags: { bar: String(barRating) },
          }),
        );
        if (!result.success) throw new Error(result.error.errors.join('\n'));
        expect(result.data.unit).toMatchObject({
          barRating,
          armorType: barArmorTypeCode(barRating),
        });
        // TestSupportVehicle.java:1299-1302 (48fcb2f64). At tech F only BAR 10
        // in these examples exceeds 50 kg per point without an armored chassis.
        expect(handler.validate(result.data.unit).errors).toEqual(
          barRating === 10
            ? [expect.stringMatching(/50kg.*Armored Chassis/)]
            : [],
        );
      },
    );

    it.each(['-1', '0', '1', '11', 'bad', '7.5', '5x'])(
      'rejects explicit invalid BAR %s without replacing it with 5',
      (bar) => {
        const result = handler.parse(
          createMockBlkDocument({ rawTags: { bar } }),
        );
        if (!result.success) throw new Error(result.error.errors.join('\n'));
        const unit = result.data.unit;
        expect(unit.barRating).not.toBe(5);
        const validation = handler.validate(unit);
        expect(validation.isValid).toBe(false);
        expect(validation.errors).toContainEqual(expect.stringMatching(/BAR/i));
        expect(() => handler.calculateBV(unit)).toThrow(/BAR/i);
      },
    );
  });

  describe('validate - armor rules', () => {
    it('should pass validation when armor is within maximum', () => {
      const doc = createMockBlkDocument({
        tonnage: 20,
        armor: [10, 8, 8, 6], // Total: 32
        rawTags: { bar: '10' },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.errors.some((e) => e.includes('exceeds maximum'))).toBe(
        false,
      );
    });

    it('should fail validation when armor exceeds maximum', () => {
      const doc = createMockBlkDocument({
        tonnage: 10,
        armor: [50, 40, 40, 30], // Total: 160, way over max
        rawTags: { bar: '5' },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(false);
      expect(validation.errors.some((e) => e.includes('exceeds maximum'))).toBe(
        true,
      );
    });
  });

  describe('validate - cargo info', () => {
    it('should include cargo capacity info when present', () => {
      const doc = createMockBlkDocument({
        rawTags: { cargo: '10' },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(
        validation.infos.some((i) => i.includes('10 tons of cargo capacity')),
      ).toBe(true);
    });

    it('should not include cargo info when cargo is 0', () => {
      const doc = createMockBlkDocument({
        rawTags: {},
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.infos.some((i) => i.includes('cargo capacity'))).toBe(
        false,
      );
    });
  });

  describe('validate & weight precision - small support (<5t) whole kilograms vs >=5t 0.01t', () => {
    // Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
    // EntityWeightClass.java:76 (LESS_THAN_5), RoundWeight.java:84-88,
    // TestSupportVehicle.java:756-765,1006.
    function parseSmallSupport(tonnage: number, fuel: number) {
      // Stationary wheeled engine-less (code 8 = NONE) tech D (struct = ceil_kg(tonnage * 0.12)),
      // 0 armor, 0 engine -> exact = struct + fuel.
      const doc = createMockBlkDocument({
        name: `Small SV ${tonnage}t`,
        tonnage,
        cruiseMP: 0,
        engineType: 8,
        motionType: 'Wheeled',
        armor: [0, 0, 0, 0],
        equipmentByLocation: {},
        fuel,
        rawTags: {
          bar: '5',
          structural_tech_rating: '3',
          engine_tech_rating: '3',
          armor_tech_rating: '3',
          fuel: String(fuel),
        },
      });
      const parsed = handler.parse(doc);
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
      return {
        unit: parsed.data.unit,
        validation: handler.validate(parsed.data.unit),
      };
    }

    it('keeps 4.999 t exact in whole kg without rounding totalWeight to 5 and enforces +1 kg / sub-kg ceil', () => {
      // 4.999 t wheeled tech D structure = ceil_kg(4.999 * 0.12 = 0.59988) = 0.6 t.
      const atLimit = parseSmallSupport(4.999, 4.399);
      expect(atLimit.unit.totalWeight).toBe(4.999);
      expect(atLimit.unit.remainingTonnage).toBe(0);
      expect(handler.calculateWeight(atLimit.unit)).toBe(4.999);
      expect(atLimit.validation.isValid).toBe(true);

      const underBy4Kg = parseSmallSupport(4.999, 4.395);
      expect(underBy4Kg.unit.totalWeight).toBe(4.995);
      expect(underBy4Kg.unit.remainingTonnage).toBe(0.004);
      expect(underBy4Kg.validation.isValid).toBe(true);

      // Sub-kg exact 4.9984 -> ceilSupportWeight = 4.999 (0 kg remaining, valid).
      const subKgWithin = parseSmallSupport(4.999, 4.3984);
      expect(subKgWithin.unit.totalWeight).toBe(4.999);
      expect(subKgWithin.unit.remainingTonnage).toBe(0);
      expect(subKgWithin.validation.isValid).toBe(true);

      // Sub-kg exact 4.9994 (+400 g) -> ceilSupportWeight = 5.000 (-1 kg, overweight).
      const subKgOver = parseSmallSupport(4.999, 4.3994);
      expect(subKgOver.unit.totalWeight).toBe(5);
      expect(subKgOver.unit.remainingTonnage).toBe(-0.001);
      expect(subKgOver.validation.isValid).toBe(false);
      expect(subKgOver.validation.errors).toContain(
        'Total weight (5,000 kg) exceeds tonnage (4,999 kg)',
      );

      // +1 kg (5.000 t) and +5 kg (5.004 t) both fail without double ceiling.
      const overBy1Kg = parseSmallSupport(4.999, 4.4);
      expect(overBy1Kg.unit.totalWeight).toBe(5);
      expect(overBy1Kg.unit.remainingTonnage).toBe(-0.001);
      expect(overBy1Kg.validation.isValid).toBe(false);
      expect(overBy1Kg.validation.errors).toContain(
        'Total weight (5,000 kg) exceeds tonnage (4,999 kg)',
      );

      const overBy5Kg = parseSmallSupport(4.999, 4.404);
      expect(overBy5Kg.unit.totalWeight).toBe(5.004);
      expect(overBy5Kg.unit.remainingTonnage).toBe(-0.005);
      expect(overBy5Kg.validation.isValid).toBe(false);
      expect(overBy5Kg.validation.errors).toContain(
        'Total weight (5,004 kg) exceeds tonnage (4,999 kg)',
      );
    });

    it('rejects +1 kg consistently on 4.054 t (Beast Riot Car) and 2.263 t (Tracked Quad) chassis', () => {
      // 4.054 t wheeled tech D structure = ceil_kg(4.054 * 0.12 = 0.48648) = 0.487 t.
      const beastAt = parseSmallSupport(4.054, 4.054 - 0.487);
      expect(beastAt.unit.totalWeight).toBe(4.054);
      expect(beastAt.unit.remainingTonnage).toBe(0);
      expect(beastAt.validation.isValid).toBe(true);

      const beastOver = parseSmallSupport(4.054, 4.055 - 0.487);
      expect(beastOver.unit.totalWeight).toBe(4.055);
      expect(beastOver.unit.remainingTonnage).toBe(-0.001);
      expect(beastOver.validation.isValid).toBe(false);
      expect(beastOver.validation.errors).toContain(
        'Total weight (4,055 kg) exceeds tonnage (4,054 kg)',
      );

      // 2.263 t wheeled tech D structure = ceil_kg(2.263 * 0.12 = 0.27156) = 0.272 t.
      const quadAt = parseSmallSupport(2.263, 2.263 - 0.272);
      expect(quadAt.unit.totalWeight).toBe(2.263);
      expect(quadAt.unit.remainingTonnage).toBe(0);
      expect(quadAt.validation.isValid).toBe(true);

      const quadOver = parseSmallSupport(2.263, 2.264 - 0.272);
      expect(quadOver.unit.totalWeight).toBe(2.264);
      expect(quadOver.unit.remainingTonnage).toBe(-0.001);
      expect(quadOver.validation.isValid).toBe(false);
      expect(quadOver.validation.errors).toContain(
        'Total weight (2,264 kg) exceeds tonnage (2,263 kg)',
      );
    });

    it('keeps >=5 t medium support vehicles on the 0.01 t finished-capacity rule', () => {
      // 5 t wheeled tech D medium structure = ceil_half(5 * 0.15 = 0.75) = 1.0 t.
      const atSubCent = parseSmallSupport(5, 4.004);
      expect(atSubCent.unit.totalWeight).toBe(5);
      expect(atSubCent.unit.remainingTonnage).toBe(0);
      expect(atSubCent.validation.isValid).toBe(true);

      const overByHalfCent = parseSmallSupport(5, 4.005);
      expect(overByHalfCent.unit.totalWeight).toBe(5.01);
      expect(overByHalfCent.unit.remainingTonnage).toBe(-0.01);
      expect(overByHalfCent.validation.isValid).toBe(false);
      expect(overByHalfCent.validation.errors).toContain(
        'Total weight (5.01t) exceeds tonnage (5t)',
      );
    });
  });

  // ==========================================================================
  // Calculations
  // ==========================================================================
});
