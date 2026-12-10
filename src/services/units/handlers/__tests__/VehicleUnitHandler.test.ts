/**
 * VehicleUnitHandler Tests
 *
 * Tests for vehicle BLK parsing and validation
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md Phase 2.2.8
 */

import { VehicleLocation } from '@/types/construction/UnitLocation';
import { WeightClass } from '@/types/enums/WeightClass';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';

import {
  VehicleUnitHandler,
  createVehicleHandler,
} from '../VehicleUnitHandler';

// ============================================================================
// Test Fixtures
// ============================================================================

/**
 * Create a mock BLK document for testing
 */
function createMockBlkDocument(
  overrides: Partial<IBlkDocument> = {},
): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'Tank',
    mappedUnitType: UnitType.VEHICLE,
    name: 'Scorpion',
    model: 'Light Tank',
    year: 2807,
    type: 'IS Level 1',
    tonnage: 25,
    cruiseMP: 4,
    armor: [16, 12, 12, 10, 8],
    equipmentByLocation: {
      'Front Equipment': ['Medium Laser'],
      'Turret Equipment': ['AC/5', 'Ammo AC/5'],
    },
    rawTags: {},
    ...overrides,
  };
}

/**
 * Create a tracked tank document
 */
function createTrackedTankDocument(): IBlkDocument {
  return createMockBlkDocument({
    motionType: 'Tracked',
    tonnage: 60,
    cruiseMP: 4,
    armor: [40, 30, 30, 20, 30],
    equipmentByLocation: {
      'Turret Equipment': ['Large Laser', 'Medium Laser', 'Medium Laser'],
      'Front Equipment': ['Machine Gun'],
      'Body Equipment': ['Ammo MG (100)'],
    },
    rawTags: {},
  });
}

/**
 * Create a hover tank document
 */
function createHoverTankDocument(): IBlkDocument {
  return createMockBlkDocument({
    motionType: 'Hover',
    tonnage: 35,
    cruiseMP: 8,
    jumpingMP: 0,
    armor: [24, 18, 18, 12, 16],
    equipmentByLocation: {
      'Turret Equipment': ['SRM 4', 'SRM 4'],
      'Body Equipment': ['Ammo SRM 4 (25)'],
    },
    rawTags: {},
  });
}

/**
 * Create a superheavy vehicle document
 */
function createSuperheavyDocument(): IBlkDocument {
  return createMockBlkDocument({
    name: 'Behemoth',
    model: 'II',
    tonnage: 150,
    motionType: 'Tracked',
    cruiseMP: 2,
    armor: [100, 80, 80, 60, 60],
    type: 'IS Level 2',
    equipmentByLocation: {
      'Turret Equipment': ['Gauss Rifle', 'Large Laser', 'Large Laser'],
    },
    rawTags: {},
  });
}

// ============================================================================
// Tests
// ============================================================================

describe('VehicleUnitHandler', () => {
  let handler: VehicleUnitHandler;

  beforeEach(() => {
    handler = createVehicleHandler();
  });

  describe('handler properties', () => {
    it('should have correct unit type', () => {
      expect(handler.unitType).toBe(UnitType.VEHICLE);
    });

    it('should have correct display name', () => {
      expect(handler.displayName).toBe('Combat Vehicle');
    });

    it('should return vehicle locations', () => {
      const locations = handler.getLocations();
      expect(locations).toContain(VehicleLocation.FRONT);
      expect(locations).toContain(VehicleLocation.TURRET);
      expect(locations).toContain(VehicleLocation.BODY);
    });
  });

  describe('canHandle', () => {
    it('should handle Tank unit type', () => {
      const doc = createMockBlkDocument();
      expect(handler.canHandle(doc)).toBe(true);
    });

    it('should handle mapped Vehicle unit type', () => {
      const doc = createMockBlkDocument({
        unitType: 'Naval',
        mappedUnitType: UnitType.VEHICLE,
      });
      expect(handler.canHandle(doc)).toBe(true);
    });

    it('should not handle BattleMech unit type', () => {
      const doc = createMockBlkDocument({
        unitType: 'BattleMech',
        mappedUnitType: UnitType.BATTLEMECH,
      });
      expect(handler.canHandle(doc)).toBe(false);
    });
  });

  describe('parse', () => {
    it.each([
      ['Turret', undefined, TurretType.SINGLE, false, true, false],
      ['Turret Equipment', undefined, TurretType.SINGLE, false, true, false],
      ['Sponson Turret Equipment', undefined, undefined, false, true, true],
      ['Rear Equipment', undefined, undefined, true, false, false],
      ['Turret 2 Equipment', undefined, undefined, false, true, false],
      ['Body', 'dual', TurretType.DUAL, false, false, false],
      ['Body', 'chin', TurretType.CHIN, false, false, false],
      ['Body', 'unknown', TurretType.SINGLE, false, false, false],
    ])(
      'preserves mount and primary-turret policy for %s / %s',
      (
        location,
        explicitType,
        turretType,
        isRearMounted,
        isTurretMounted,
        isSponsonMounted,
      ) => {
        // Four armor values: no Turret in the layout, so only the equipment
        // block or the explicit type can install a turret (BLKTankFile.java:185).
        const result = handler.parse(
          createMockBlkDocument({
            armor: [16, 12, 12, 10],
            equipmentByLocation: { [location]: ['Medium Laser'] },
            rawTags: explicitType ? { turrettype: explicitType } : {},
          }),
        );
        expect(result.success).toBe(true);
        expect(result.data?.unit.turret?.type).toBe(turretType);
        expect(result.data?.unit.equipment[0]).toMatchObject({
          isRearMounted,
          isTurretMounted,
          isSponsonMounted,
        });
      },
    );

    it('does not infer a primary turret from an empty equipment block', () => {
      const result = handler.parse(
        createMockBlkDocument({
          armor: [16, 12, 12, 10],
          equipmentByLocation: { Turret: [] },
        }),
      );
      expect(result.success).toBe(true);
      expect(result.data?.unit.turret).toBeUndefined();
    });

    it('should parse basic tank successfully', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit).toBeDefined();
      expect(result.data?.unit?.unitType).toBe(UnitType.VEHICLE);
      expect(result.data?.unit?.tonnage).toBe(25);
      expect(result.data?.unit?.metadata.chassis).toBe('Scorpion');
      expect(result.data?.unit?.metadata.model).toBe('Light Tank');
    });

    it('should parse represented water chassis mods from equipment and raw tags', () => {
      const doc = createMockBlkDocument({
        equipmentByLocation: {
          'Body Equipment': [
            'Combat Vehicle Chassis Mod [Limited Amphibious]',
            'Combat Vehicle Chassis Mod (Flotation Hull)',
          ],
        },
        rawTags: {
          fully_amphibious: 'true',
        },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit).toMatchObject({
        hasFlotationHull: true,
        isAmphibious: true,
        limitedAmphibious: true,
      });
    });

    it('should parse tracked tank motion type', () => {
      const doc = createTrackedTankDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.motionType).toBe(GroundMotionType.TRACKED);
    });

    it('should parse hover tank motion type', () => {
      const doc = createHoverTankDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.motionType).toBe(GroundMotionType.HOVER);
    });

    it('should calculate flank MP correctly', () => {
      const doc = createMockBlkDocument({ cruiseMP: 4 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.movement.cruiseMP).toBe(4);
      expect(result.data?.unit?.movement.flankMP).toBe(6); // 4 * 1.5 = 6
    });

    // Audit 2026-06-09 C-14: flank MP rounds UP — MegaMek Entity.getRunMP is
    // ceil(walk MP * 1.5) (Tank inherits it) and the project's own BLK Python
    // converter (blk_vehicle_converter.py) uses math.ceil.
    it('should round flank MP up for odd cruise values', () => {
      const doc = createMockBlkDocument({ cruiseMP: 5 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.movement.flankMP).toBe(8); // ceil(5 * 1.5) = 8
    });

    it('should parse armor by location in BLK order (Front, Right, Left, Rear, Turret)', () => {
      const doc = createMockBlkDocument({
        armor: [20, 16, 14, 10, 12],
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.armorByLocation[VehicleLocation.FRONT]).toBe(
        20,
      );
      expect(result.data?.unit?.armorByLocation[VehicleLocation.RIGHT]).toBe(
        16,
      );
      expect(result.data?.unit?.armorByLocation[VehicleLocation.LEFT]).toBe(14);
      expect(result.data?.unit?.armorByLocation[VehicleLocation.REAR]).toBe(10);
      expect(result.data?.unit?.armorByLocation[VehicleLocation.TURRET]).toBe(
        12,
      );
    });

    it('should calculate total armor points', () => {
      const doc = createMockBlkDocument({
        armor: [20, 15, 15, 10, 12], // Total: 72
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.totalArmorPoints).toBe(72);
    });

    it('should detect turret from equipment', () => {
      const doc = createMockBlkDocument({
        equipmentByLocation: {
          'Turret Equipment': ['AC/5'],
        },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.turret).toBeDefined();
      expect(result.data?.unit?.turret?.type).toBe(TurretType.SINGLE);
    });

    it('should parse equipment locations', () => {
      const doc = createMockBlkDocument({
        equipmentByLocation: {
          'Front Equipment': ['Medium Laser'],
          'Turret Equipment': ['AC/5'],
          'Body Equipment': ['Ammo AC/5'],
        },
      });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.equipment.length).toBe(3);

      const frontEquip = result.data?.unit?.equipment.find(
        (e) => e.location === VehicleLocation.FRONT,
      );
      expect(frontEquip?.name).toBe('Medium Laser');
      expect(frontEquip?.isTurretMounted).toBe(false);

      const turretEquip = result.data?.unit?.equipment.find(
        (e) => e.location === VehicleLocation.TURRET,
      );
      expect(turretEquip?.name).toBe('AC/5');
      expect(turretEquip?.isTurretMounted).toBe(true);
    });

    it('should identify superheavy vehicles', () => {
      const doc = createSuperheavyDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.isSuperheavy).toBe(true);
    });

    it('should parse tech base from type string', () => {
      const isDoc = createMockBlkDocument({ type: 'IS Level 2' });
      const clanDoc = createMockBlkDocument({ type: 'Clan Level 3' });

      const isResult = handler.parse(isDoc);
      const clanResult = handler.parse(clanDoc);

      expect(isResult.data?.unit?.techBase).toBe('Inner Sphere');
      expect(clanResult.data?.unit?.techBase).toBe('Clan');
    });
  });

  describe('validate', () => {
    it('should pass validation for valid vehicle', () => {
      const doc = createMockBlkDocument();
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const validateResult = handler.validate(parseResult.data!.unit);
      expect(validateResult.isValid).toBe(true);
      expect(validateResult.errors).toHaveLength(0);
    });

    it('should fail validation for zero tonnage', () => {
      const doc = createMockBlkDocument({ tonnage: 0 });
      const parseResult = handler.parse(doc);

      // Parse will fail due to invalid tonnage
      expect(parseResult.success).toBe(false);
      expect(parseResult.error!.errors.length).toBeGreaterThan(0);
    });

    it('should fail validation for excessive armor', () => {
      const doc = createMockBlkDocument({
        tonnage: 25,
        armor: [100, 100, 100, 100, 100], // Way over max
      });
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const validateResult = handler.validate(parseResult.data!.unit);
      expect(validateResult.isValid).toBe(false);
      expect(
        validateResult.errors.some((e) => e.includes('exceeds maximum')),
      ).toBe(true);
    });

    describe('turret weight (owner ruling 5: no capacity cap)', () => {
      const turretDoc = () =>
        createMockBlkDocument({
          tonnage: 25,
          equipmentByLocation: { 'Turret Equipment': ['AC/5'] },
        });

      it('accepts a turret carrying more than 10% of tonnage', () => {
        const unit = handler.parse(turretDoc()).data!.unit;
        // 12 t on a 25 t chassis is 48%, far past the old 10% cap.
        const heavyTurret = {
          ...unit,
          turret: { ...unit.turret!, currentWeight: 12 },
        };

        const result = handler.validate(heavyTurret);

        expect(result.errors).toEqual([]);
        expect(result.isValid).toBe(true);
      });

      it('still rejects an overweight vehicle through total weight', () => {
        const unit = handler.parse(turretDoc()).data!.unit;
        const overweight = {
          ...unit,
          totalWeight: unit.tonnage + 1,
          turret: { ...unit.turret!, currentWeight: 12 },
        };

        const result = handler.validate(overweight);

        expect(result.isValid).toBe(false);
        expect(result.errors).toEqual([
          'Total weight (26.00t) exceeds tonnage (25t)',
        ]);
      });

      it('does not carry a per-turret capacity on the parsed turret', () => {
        const unit = handler.parse(turretDoc()).data!.unit;

        expect(unit.turret).toBeDefined();
        expect(unit.turret).not.toHaveProperty('maxWeight');
      });
    });

    it('should warn about hover vehicles over 50 tons', () => {
      const baseDoc = createHoverTankDocument();
      const modifiedDoc: IBlkDocument = { ...baseDoc, tonnage: 55 };
      const parseResult = handler.parse(modifiedDoc);
      expect(parseResult.success).toBe(true);

      const validateResult = handler.validate(parseResult.data!.unit);
      expect(
        validateResult.warnings.some((w) =>
          w.includes('Hover vehicles over 50 tons'),
        ),
      ).toBe(true);
    });
  });

  describe('calculations', () => {
    it('should explicitly reject incomplete weight totals', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      expect(() => handler.calculateWeight(result.data!.unit)).toThrow(
        /weight is incomplete/,
      );
    });

    it('should calculate BV', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const bv = handler.calculateBV(result.data!.unit);
      expect(bv).toBeGreaterThan(0);
    });

    it('should calculate cost', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const cost = handler.calculateCost(result.data!.unit);
      expect(cost).toBeGreaterThan(0);
    });
  });

  describe('serialization', () => {
    it('should serialize vehicle', () => {
      const doc = createMockBlkDocument();
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const serializeResult = handler.serialize(parseResult.data!.unit);
      expect(serializeResult.success).toBe(true);
      expect(serializeResult.data?.serialized).toBeDefined();
      expect(serializeResult.data?.serialized?.chassis).toBe('Scorpion');
      expect(serializeResult.data?.serialized?.model).toBe('Light Tank');
    });
  });

  // EntityWeightClass.java:79 at MegaMek 48fcb2f64, Super Heavy above 100 t;
  // the 36-39 t band is where the mech bands (<=35 Light) used to bite.
  it.each([
    [37, WeightClass.LIGHT],
    [40, WeightClass.MEDIUM],
    [79, WeightClass.HEAVY],
    [100, WeightClass.ASSAULT],
    [150, WeightClass.SUPERHEAVY],
  ])('classifies a %s t tank as %s', (tonnage, cls) => {
    const result = handler.parse(
      createMockBlkDocument({ tonnage, motionType: 'Tracked' }),
    );
    expect(result.data?.unit.weightClass).toBe(cls);
  });
});
