/**
 * AerospaceUnitHandler Tests
 *
 * Tests for aerospace fighter BLK parsing and validation
 */

import type { IBlkDocument } from '@/types/formats/BlkFormat';

import { AerospaceCockpitType } from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';

import shilone from '../../../../../../../public/data/units/aerospace/Shilone SL-17.json';
import {
  type AerospaceUnitHandler,
  createAerospaceHandler,
} from '../AerospaceUnitHandler';

// ============================================================================
// Test Fixtures
// ============================================================================

function createMockBlkDocument(
  overrides: Partial<IBlkDocument> = {},
): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'Aero',
    mappedUnitType: UnitType.AEROSPACE,
    name: 'Stuka',
    model: 'STU-K5',
    year: 2571,
    type: 'IS Level 2',
    tonnage: 100,
    safeThrust: 5,
    fuel: 400,
    structuralIntegrity: 8,
    heatsinks: 20,
    sinkType: 0,
    armor: [30, 24, 24, 18],
    equipmentByLocation: {
      'Nose Equipment': ['Large Laser', 'Large Laser'],
      'Left Wing Equipment': ['Medium Laser', 'Medium Laser'],
      'Right Wing Equipment': ['Medium Laser', 'Medium Laser'],
    },
    rawTags: {},
    ...overrides,
  };
}

function createLightFighterDocument(): IBlkDocument {
  return createMockBlkDocument({
    name: 'Sparrowhawk',
    model: 'SPR-H5',
    tonnage: 30,
    safeThrust: 9,
    fuel: 200,
    structuralIntegrity: 4,
    heatsinks: 10,
    armor: [15, 10, 10, 8],
    equipmentByLocation: {
      'Nose Equipment': ['Medium Laser', 'Medium Laser'],
    },
  });
}

// ============================================================================
// Tests
// ============================================================================

describe('AerospaceUnitHandler', () => {
  let handler: AerospaceUnitHandler;

  beforeEach(() => {
    handler = createAerospaceHandler();
  });

  describe('handler properties', () => {
    it('should have correct unit type', () => {
      expect(handler.unitType).toBe(UnitType.AEROSPACE);
    });

    it('should have correct display name', () => {
      expect(handler.displayName).toBe('Aerospace Fighter');
    });
  });

  describe('canHandle', () => {
    it('should handle Aero unit type', () => {
      const doc = createMockBlkDocument();
      expect(handler.canHandle(doc)).toBe(true);
    });

    it('should not handle Vehicle unit type', () => {
      const doc = createMockBlkDocument({
        unitType: 'Tank',
        mappedUnitType: UnitType.VEHICLE,
      });
      expect(handler.canHandle(doc)).toBe(false);
    });
  });

  describe('parse', () => {
    it('should parse heavy fighter successfully', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit).toBeDefined();
      expect(result.data?.unit?.unitType).toBe(UnitType.AEROSPACE);
      expect(result.data?.unit?.tonnage).toBe(100);
      expect(result.data?.unit?.metadata.chassis).toBe('Stuka');
    });

    it('should parse thrust values', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.movement.safeThrust).toBe(5);
      expect(result.data?.unit?.movement.maxThrust).toBe(8);
    });

    it('should parse fuel', () => {
      const doc = createMockBlkDocument({ fuel: 400 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.fuel).toBe(400);
    });

    it('derives structural integrity and ignores the tag, as MegaMek does', () => {
      // 100 t, thrust 5: max(floor(100 / 10), 5) = 10 (Aero.java:804-808).
      const doc = createMockBlkDocument({ structuralIntegrity: 8 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.structuralIntegrity).toBe(10);
    });

    it('should parse armor by arc', () => {
      const doc = createMockBlkDocument({ armor: [30, 24, 24, 18] });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.armorByArc.nose).toBe(30);
      expect(result.data?.unit?.armorByArc.leftWing).toBe(24);
      expect(result.data?.unit?.armorByArc.rightWing).toBe(24);
      expect(result.data?.unit?.armorByArc.aft).toBe(18);
    });

    it('should calculate total armor', () => {
      const doc = createMockBlkDocument({ armor: [30, 24, 24, 18] });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.totalArmorPoints).toBe(96);
    });

    it('should parse equipment by arc', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.equipment.length).toBe(6);
    });

    it('should always be aerodyne motion type', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.motionType).toBe(AerospaceMotionType.AERODYNE);
    });

    it('should parse light fighter', () => {
      const doc = createLightFighterDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.tonnage).toBe(30);
      expect(result.data?.unit?.movement.safeThrust).toBe(9);
    });
  });

  // Lucifer III LCR-3 and Seydlitz SYD-45X carry this laser and no bomb bay
  // (MiscType.java:12413-12419 registers only "Bomb Bay").
  it.each([
    ['Bombast Laser', false],
    ['Bomb Bay', true],
  ])('reads %s as a bomb bay: %s', (name, expected) => {
    const result = handler.parse(
      createMockBlkDocument({
        equipmentByLocation: { 'Nose Equipment': [name] },
      }),
    );

    expect(result.data?.unit?.hasBombBay).toBe(expected);
  });

  // One bay for each "Bomb Bay" entry (MiscType.java:12413-12419), as the unit
  // converter counts them; not 10% of the tonnage.
  it('counts the bomb bays as the bomb capacity', () => {
    const result = handler.parse(
      createMockBlkDocument({
        equipmentByLocation: {
          'Nose Equipment': ['Bomb Bay', 'Medium Laser'],
          'Aft Equipment': ['Bomb Bay'],
        },
      }),
    );

    expect(result.data?.unit?.bombCapacity).toBe(2);
  });

  describe('validate', () => {
    it('should pass validation for valid aerospace', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(true);
    });

    it('should fail validation for low heat sinks', () => {
      const doc = createMockBlkDocument({ heatsinks: 5 });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(false);
      expect(validation.errors.some((e) => e.includes('heat sinks'))).toBe(
        true,
      );
    });

    it('should warn about low fuel', () => {
      const doc = createMockBlkDocument({ fuel: 50 });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(
        validation.warnings.some((w) => w.toLowerCase().includes('fuel')),
      ).toBe(true);
    });
  });

  describe('calculations', () => {
    it('uses the Java engine mass for canonical Shilone SL-17', () => {
      const result = handler.parse(
        createMockBlkDocument({
          name: shilone.chassis,
          model: shilone.model,
          tonnage: shilone.tonnage,
          safeThrust: shilone.movement.safeThrust,
          fuel: shilone.fuel,
          heatsinks: shilone.heatSinks.count,
          armor: Object.values(shilone.armor.byArc),
        }),
      );
      if (!result.success) throw new Error(JSON.stringify(result.error));
      // Java engine = 13.5 t; remaining handler approximations = 33 t.
      // The complete Java unit weighs 65 t; this method is not its mass owner.
      expect(handler.calculateWeight(result.data.unit)).toBe(46.5);
    });

    it.each([
      [0, 19],
      [1, 38],
      [2, 9.5],
      [4, 14.5],
      [5, 28.5],
    ])('decodes BLK engine %s before computing mass', (engineType, mass) => {
      const result = handler.parse(createMockBlkDocument({ engineType }));
      if (!result.success) throw new Error(JSON.stringify(result.error));
      expect(handler.calculateWeight(result.data.unit)).toBe(mass + 31);
    });

    it('uses the parsed primitive cockpit for the rating factor', () => {
      const result = handler.parse(
        createMockBlkDocument({
          tonnage: 45,
          safeThrust: 5,
          cockpitType: 3,
          heatsinks: 10,
          armor: [0, 0, 0, 0],
        }),
      );
      if (!result.success) throw new Error(JSON.stringify(result.error));
      expect(result.data.unit.cockpitType).toBe(AerospaceCockpitType.PRIMITIVE);
      expect(handler.calculateWeight(result.data.unit)).toBe(15.5);
    });

    it('fails explicitly when the engine owner has no supported mass', () => {
      const result = handler.parse(createMockBlkDocument({ engineType: 8 }));
      if (!result.success) throw new Error(JSON.stringify(result.error));
      expect(() => handler.calculateWeight(result.data.unit)).toThrow(
        'Unsupported aerospace engine mass',
      );
    });

    it('should calculate weight', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const weight = handler.calculateWeight(result.data!.unit);
      expect(weight).toBeGreaterThan(0);
    });

    it('should calculate BV', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const bv = handler.calculateBV(result.data!.unit);
      expect(bv).toBeGreaterThan(0);
    });
  });
});
