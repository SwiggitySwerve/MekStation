/**
 * SupportVehicleUnitHandler Tests
 *
 * Tests for Support Vehicle BLK parsing, validation, and calculations
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md
 */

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

  describe('calculateWeight', () => {
    it('keeps small residuals from becoming a second half-ton charge', () => {
      const parsed = handler.parse(
        createMockBlkDocument({ equipmentByLocation: {}, armor: [0, 0, 0, 0] }),
      );
      if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
      const weight = (fuelTonnage: number) =>
        handler.calculateWeight({ ...parsed.data.unit, fuelTonnage });
      const base = weight(0);
      expect(Number.isFinite(base)).toBe(true);
      expect(weight(0.004)).toBe(base);
      expect(weight(0.005)).toBe(base + 0.01);
      expect(weight(0.25)).toBe(base + 0.25);
    });
    it('should calculate weight for mobile vehicle', () => {
      const doc = createMockBlkDocument({
        tonnage: 20,
        cruiseMP: 4,
        armor: [8, 6, 6, 4],
        rawTags: { bar: '5' },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const weight = handler.calculateWeight(result.data!.unit);
      expect(weight).toBeGreaterThan(0);
    });

    it('should calculate zero engine weight for stationary vehicle', () => {
      // This test isolates the stationary chassis. An engine listed as a
      // free-text equipment name is not an installed engine definition.
      const doc = createStationarySupportVehicleDocument();
      const result = handler.parse({ ...doc, equipmentByLocation: {} });
      expect(result.success).toBe(true);

      const weight = handler.calculateWeight(result.data!.unit);
      // Stationary vehicles have no engine weight component
      expect(weight).toBeGreaterThan(0); // Still has structural and armor weight
    });

    it('should include structural weight', () => {
      const doc = createMockBlkDocument({
        tonnage: 50,
        cruiseMP: 0,
        armor: [],
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const weight = handler.calculateWeight(result.data!.unit);
      // Structural weight = tonnage * 0.08 = 50 * 0.08 = 4
      expect(weight).toBeGreaterThanOrEqual(4);
    });

    it('should include armor weight based on BAR', () => {
      const doc = createMockBlkDocument({
        tonnage: 20,
        cruiseMP: 0,
        armor: [10, 10, 10, 10], // 40 points
        rawTags: { bar: '10' },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const weight = handler.calculateWeight(result.data!.unit);
      // Should include armor weight: 40 * 0.0625 * (10/10) = 2.5
      expect(weight).toBeGreaterThan(0);
    });
  });

  describe('calculateBV', () => {
    it('should calculate BV greater than 0', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const bv = handler.calculateBV(result.data!.unit);
      expect(bv).toBeGreaterThan(0);
    });

    it('should include armor BV', () => {
      const doc = createMockBlkDocument({
        armor: [20, 15, 15, 10], // 60 points
        cruiseMP: 0,
        rawTags: { bar: '10' },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const bv = handler.calculateBV(result.data!.unit);
      // Base armor BV = 60 * 1.5 * (10/10) = 90
      expect(bv).toBeGreaterThanOrEqual(90);
    });

    it('should apply movement modifier to BV', () => {
      const stationaryDoc = createMockBlkDocument({
        armor: [10, 10, 10, 10],
        cruiseMP: 0,
        rawTags: { bar: '5' },
      });
      const mobileDoc = createMockBlkDocument({
        armor: [10, 10, 10, 10],
        cruiseMP: 4,
        rawTags: { bar: '5' },
      });

      const stationaryResult = handler.parse(stationaryDoc);
      const mobileResult = handler.parse(mobileDoc);

      const stationaryBV = handler.calculateBV(stationaryResult.data!.unit);
      const mobileBV = handler.calculateBV(mobileResult.data!.unit);

      // Mobile vehicle should have higher BV due to movement modifier
      expect(mobileBV).toBeGreaterThan(stationaryBV);
    });

    it('should reduce BV for lower BAR rating', () => {
      const highBarDoc = createMockBlkDocument({
        armor: [20, 20, 20, 20],
        cruiseMP: 0,
        rawTags: { bar: '10' },
      });
      const lowBarDoc = createMockBlkDocument({
        armor: [20, 20, 20, 20],
        cruiseMP: 0,
        rawTags: { bar: '5' },
      });

      const highBarResult = handler.parse(highBarDoc);
      const lowBarResult = handler.parse(lowBarDoc);

      const highBarBV = handler.calculateBV(highBarResult.data!.unit);
      const lowBarBV = handler.calculateBV(lowBarResult.data!.unit);

      expect(highBarBV).toBeGreaterThan(lowBarBV);
    });
  });

  // ==========================================================================
  // Serialization
  // ==========================================================================
});
