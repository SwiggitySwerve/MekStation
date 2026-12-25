/**
 * SupportVehicleUnitHandler Tests
 *
 * Tests for Support Vehicle BLK parsing, validation, and calculations
 */

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { TechBase, RulesLevel, WeightClass } from '@/types/enums';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';

import {
  type SupportVehicleUnitHandler,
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

  describe('parse - cargo capacity', () => {
    it('should parse cargo capacity from cargo tag', () => {
      const doc = createMockBlkDocument({
        rawTags: { cargo: '10' },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.cargoCapacity).toBe(10);
    });

    it('should parse cargo capacity from cargocapacity tag', () => {
      const doc = createMockBlkDocument({
        rawTags: { cargocapacity: '15.5' },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.cargoCapacity).toBe(15.5);
    });

    it('should default cargo capacity to 0', () => {
      const doc = createMockBlkDocument({
        rawTags: {},
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.cargoCapacity).toBe(0);
    });

    it('should parse cargo from array value', () => {
      const doc = createMockBlkDocument({
        rawTags: { cargo: ['20', '30'] },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.cargoCapacity).toBe(20);
    });
  });

  // ==========================================================================
  // Parsing - Tech Ratings
  // ==========================================================================

  describe('parse - tech ratings', () => {
    it('should parse structural tech rating', () => {
      const doc = createMockBlkDocument({
        rawTags: { structuraltechrating: '6' },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.structuralTechRating).toBe(6);
    });

    it('should parse armor tech rating', () => {
      const doc = createMockBlkDocument({
        rawTags: { armortechrating: '7' },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.armorTechRating).toBe(7);
    });

    // BLKSupportTankFile.java:137-151 reads engine_tech_rating (rating A is 0)
    // and Entity.getEngineTechRating falls back to the structural rating.
    it.each([
      [{ engine_tech_rating: '2' }, 2],
      [{ engine_tech_rating: '0', structural_tech_rating: '4' }, 0],
      [{ structural_tech_rating: '4' }, 4],
    ])('should parse engine tech rating from %j', (rawTags, expected) => {
      const result = handler.parse(createMockBlkDocument({ rawTags }));

      expect(result.success).toBe(true);
      expect(result.data?.unit?.engineTechRating).toBe(expected);
    });

    it('keeps armor tech rating A from the armortechrating tag', () => {
      const result = handler.parse(
        createMockBlkDocument({ rawTags: { armortechrating: '0' } }),
      );

      expect(result.data?.unit?.armorTechRating).toBe(0);
    });

    it('should default tech ratings to 5', () => {
      const doc = createMockBlkDocument({
        rawTags: {},
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.structuralTechRating).toBe(5);
      expect(result.data?.unit?.armorTechRating).toBe(5);
      expect(result.data?.unit?.engineTechRating).toBe(5);
    });
  });

  // ==========================================================================
  // Parsing - Armor
  // ==========================================================================

  describe('parse - armor', () => {
    it('should parse armor array', () => {
      const doc = createMockBlkDocument({
        armor: [10, 8, 8, 6],
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.armor).toEqual([10, 8, 8, 6]);
    });

    it('should calculate total armor points', () => {
      const doc = createMockBlkDocument({
        armor: [10, 8, 8, 6],
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.totalArmorPoints).toBe(32);
    });

    it.each(['10', '5'])(
      'should limit armor by tonnage and movement type, not BAR (BAR %s)',
      (bar) => {
        const doc = createMockBlkDocument({
          tonnage: 20,
          rawTags: { bar },
        });
        const result = handler.parse(doc);

        expect(result.success).toBe(true);
        // TestSupportVehicle.java:585-617: 4 + (int)(20 t * 2.0) for a wheeled vehicle
        expect(result.data?.unit?.maxArmorPoints).toBe(44);
      },
    );
  });

  // ==========================================================================
  // Parsing - Tech Base
  // ==========================================================================

  describe('parse - tech base', () => {
    it('should parse Inner Sphere tech base', () => {
      const doc = createMockBlkDocument({ type: 'IS Level 2' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.techBase).toBe(TechBase.INNER_SPHERE);
    });

    it('should parse Clan tech base', () => {
      const doc = createClanSupportVehicleDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.techBase).toBe(TechBase.CLAN);
    });

    it('should default to Inner Sphere for unspecified tech base', () => {
      const doc = createMockBlkDocument({ type: '' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.techBase).toBe(TechBase.INNER_SPHERE);
    });

    it('should handle mixed tech as Inner Sphere', () => {
      const doc = createMockBlkDocument({ type: 'Mixed (IS Chassis)' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.techBase).toBe(TechBase.INNER_SPHERE);
    });
  });

  // ==========================================================================
  // Parsing - Rules Level
  // ==========================================================================

  describe('parse - rules level', () => {
    it('should parse introductory rules level', () => {
      const doc = createMockBlkDocument({ type: 'IS Level 1' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.rulesLevel).toBe(RulesLevel.INTRODUCTORY);
    });

    it('should parse standard rules level', () => {
      const doc = createMockBlkDocument({ type: 'IS Level 2' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.rulesLevel).toBe(RulesLevel.STANDARD);
    });

    it('should parse advanced rules level', () => {
      const doc = createMockBlkDocument({ type: 'IS Level 3' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.rulesLevel).toBe(RulesLevel.ADVANCED);
    });

    it('should parse experimental rules level', () => {
      const doc = createMockBlkDocument({ type: 'IS Level 4' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.rulesLevel).toBe(RulesLevel.EXPERIMENTAL);
    });

    it('should default to standard rules level', () => {
      const doc = createMockBlkDocument({ type: 'Unknown' });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.rulesLevel).toBe(RulesLevel.STANDARD);
    });
  });

  // ==========================================================================
  // Parsing - Weight Class
  // ==========================================================================

  describe('parse - weight class', () => {
    // EntityWeightClass.getWeightClass(double, Entity) at MegaMek 48fcb2f64:
    // support vehicles take Small/Medium/Large Support by tonnage and motion
    // (the mock document has no motion_type, so the handler reads Wheeled).
    it.each([
      [4.5, WeightClass.SMALL_SUPPORT],
      [20, WeightClass.MEDIUM_SUPPORT],
      [80, WeightClass.MEDIUM_SUPPORT],
      [100, WeightClass.LARGE_SUPPORT],
    ])('classifies a %s t wheeled support vehicle as %s', (tonnage, cls) => {
      const result = handler.parse(createMockBlkDocument({ tonnage }));

      expect(result.success).toBe(true);
      expect(result.data?.unit?.weightClass).toBe(cls);
    });

    it('sizes by motion type: a 60 t hover support vehicle is Large', () => {
      const result = handler.parse(
        createMockBlkDocument({ tonnage: 60, motionType: 'Hover' }),
      );

      expect(result.success).toBe(true);
      expect(result.data?.unit?.weightClass).toBe(WeightClass.LARGE_SUPPORT);
    });
  });

  // ==========================================================================
  // Validation
  // ==========================================================================
});
