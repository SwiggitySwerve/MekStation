/**
 * ProtoMechUnitHandler Tests
 *
 * Tests for ProtoMech BLK parsing and validation
 */

import { BlkParserService } from '@/services/conversion/BlkParserService';
import { TechBase } from '@/types/enums';
import { IBlkDocument } from '@/types/formats/BlkFormat';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import weightOracle from '@/utils/construction/protomech/__tests__/fixtures/weight-java.json';
import { computeProtoWeight } from '@/utils/construction/protomech/weight';

import {
  ProtoMechUnitHandler,
  createProtoMechHandler,
} from '../ProtoMechUnitHandler';
import weightSources from './fixtures/source-load-legality.json';

// ============================================================================
// Test Fixtures
// ============================================================================

function createMockBlkDocument(
  overrides: Partial<IBlkDocument> = {},
): IBlkDocument {
  return {
    blockVersion: 1,
    version: 'MAM0',
    unitType: 'ProtoMech',
    mappedUnitType: UnitType.PROTOMECH,
    name: 'Centaur',
    model: 'Standard',
    year: 3060,
    type: 'Clan Level 3',
    tonnage: 5,
    trooperCount: 5, // Point size
    cruiseMP: 5,
    jumpingMP: 0,
    armor: [2, 7, 2, 2, 4, 1], // Head, Torso, LA, RA, Legs, Main Gun
    equipmentByLocation: {
      'Torso Equipment': ['Medium Pulse Laser'],
      'Main Gun Equipment': ['SRM 2'],
    },
    rawTags: {},
    ...overrides,
  };
}

function createGliderProtoMechDocument(): IBlkDocument {
  return createMockBlkDocument({
    name: 'Roc',
    model: 'Standard',
    tonnage: 8,
    cruiseMP: 4,
    jumpingMP: 4,
    armor: [3, 10, 3, 3, 6, 2],
    rawTags: {
      glider: 'true',
    },
  });
}

function createQuadProtoMechDocument(): IBlkDocument {
  return createMockBlkDocument({
    name: 'Satyr',
    model: 'Standard',
    tonnage: 4,
    cruiseMP: 6,
    armor: [2, 6, 0, 0, 5, 0], // No arms or main gun
    rawTags: {
      quad: 'true',
    },
    equipmentByLocation: {
      'Torso Equipment': ['ER Small Laser', 'ER Small Laser'],
    },
  });
}

// ============================================================================
// Tests
// ============================================================================

describe('ProtoMechUnitHandler', () => {
  let handler: ProtoMechUnitHandler;

  beforeEach(() => {
    handler = createProtoMechHandler();
  });

  describe('handler properties', () => {
    it('should have correct unit type', () => {
      expect(handler.unitType).toBe(UnitType.PROTOMECH);
    });

    it('should have correct display name', () => {
      expect(handler.displayName).toBe('ProtoMech');
    });
  });

  describe('canHandle', () => {
    it('should handle ProtoMech unit type', () => {
      const doc = createMockBlkDocument();
      expect(handler.canHandle(doc)).toBe(true);
    });

    it('should not handle BattleArmor unit type', () => {
      const doc = createMockBlkDocument({
        unitType: 'BattleArmor',
        mappedUnitType: UnitType.BATTLE_ARMOR,
      });
      expect(handler.canHandle(doc)).toBe(false);
    });
  });

  describe('parse', () => {
    it('should parse Centaur successfully', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit).toBeDefined();
      expect(result.data?.unit?.unitType).toBe(UnitType.PROTOMECH);
      expect(result.data?.unit?.metadata.chassis).toBe('Centaur');
    });

    it('should parse point size', () => {
      const doc = createMockBlkDocument({ trooperCount: 5 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.pointSize).toBe(5);
    });

    it('should parse weight per unit', () => {
      const doc = createMockBlkDocument({ tonnage: 5 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.weightPerUnit).toBe(5);
    });

    it('should parse movement', () => {
      const doc = createMockBlkDocument({ cruiseMP: 5, jumpingMP: 0 });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.cruiseMP).toBe(5);
      expect(result.data?.unit?.jumpMP).toBe(0);
    });

    it('should parse armor by location', () => {
      const doc = createMockBlkDocument({ armor: [2, 7, 2, 2, 4, 1] });
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.armorByLocation['Head']).toBe(2);
      expect(result.data?.unit?.armorByLocation['Torso']).toBe(7);
      expect(result.data?.unit?.armorByLocation['Left Arm']).toBe(2);
      expect(result.data?.unit?.armorByLocation['Main Gun']).toBe(1);
    });

    it('should detect main gun', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.hasMainGun).toBe(true);
    });

    it('should parse equipment', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.equipment.length).toBe(2);
    });

    it('should parse glider ProtoMech', () => {
      const doc = createGliderProtoMechDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.chassisType).toBe(ProtoChassis.GLIDER);
      expect(result.data?.unit?.jumpMP).toBe(4);
    });

    it('should parse quad ProtoMech', () => {
      const doc = createQuadProtoMechDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.chassisType).toBe(ProtoChassis.QUAD);
    });

    it('should always be Clan tech base', () => {
      const doc = createMockBlkDocument();
      const result = handler.parse(doc);

      expect(result.success).toBe(true);
      expect(result.data?.unit?.techBase).toBe(TechBase.CLAN);
    });
  });

  describe('validate', () => {
    it('should pass validation for valid ProtoMech', () => {
      const doc = createMockBlkDocument({
        equipmentByLocation: {
          'Torso Equipment': ['CLERSmallLaser'],
          'Main Gun Equipment': ['CLSRM2'],
        },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(computeProtoWeight(result.data!.unit).total).toBe(4.4);
      expect(validation.isValid).toBe(true);
    });

    it('should fail validation for too light ProtoMech', () => {
      const doc = createMockBlkDocument({ tonnage: 1 });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(false);
      expect(validation.errors.some((e) => e.includes('2–15 t'))).toBe(true);
    });

    it('should fail validation for too heavy ProtoMech', () => {
      const doc = createMockBlkDocument({ tonnage: 16 });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(false);
      expect(validation.errors.some((e) => e.includes('2–15 t'))).toBe(true);
    });

    it('should allow a quad main gun', () => {
      const doc = createQuadProtoMechDocument();
      // Add main gun equipment
      const modifiedDoc: IBlkDocument = {
        ...doc,
        equipmentByLocation: {
          'Torso Equipment': ['CLERSmallLaser'],
          'Main Gun Equipment': ['CLSRM2'],
        },
      };
      const result = handler.parse(modifiedDoc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(computeProtoWeight(result.data!.unit).total).toBe(3.75);
      expect(validation.isValid).toBe(true);
    });

    it('should fail validation for glider with insufficient running speed', () => {
      const doc = createMockBlkDocument({
        jumpingMP: 1,
        cruiseMP: 2,
        rawTags: { glider: 'true' },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);

      const validation = handler.validate(result.data!.unit);
      expect(validation.isValid).toBe(false);
      expect(
        validation.errors.some(
          (e) => e.includes('Glider') && e.includes('flanking'),
        ),
      ).toBe(true);
    });
  });

  describe('calculations', () => {
    it('should calculate single-unit construction weight via computeProtoWeight, independent of pointSize', () => {
      const doc = createMockBlkDocument({
        equipmentByLocation: {
          'Torso Equipment': ['CLERSmallLaser'],
          'Main Gun Equipment': ['CLSRM2'],
        },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);
      const unit = result.data!.unit;

      // Single-unit mass (TestProtoMek.java:170-173), not 5 * pointSize (25 t) or bay cost (10 t / 50 t).
      expect(handler.calculateWeight(unit)).toBe(4.4);
      expect(handler.calculateWeight({ ...unit, pointSize: 1 })).toBe(4.4);
      expect(handler.calculateWeight({ ...unit, pointSize: 3 })).toBe(4.4);
      expect(handler.calculateWeight({ ...unit, pointSize: Number.NaN })).toBe(
        4.4,
      );
    });

    it('should fail closed when ProtoMech construction mass is unavailable', () => {
      const doc = createMockBlkDocument({
        equipmentByLocation: {
          'Torso Equipment': ['BogusProtoLaser'],
          'Main Gun Equipment': ['CLSRM2'],
        },
      });
      const result = handler.parse(doc);
      expect(result.success).toBe(true);
      const unit = result.data!.unit;

      expect(() => handler.calculateWeight(unit)).toThrow(
        'Construction weight unavailable: BogusProtoLaser',
      );
      expect(() =>
        handler.calculateWeight({ ...unit, engineRating: 501 }),
      ).toThrow(
        'Construction weight unavailable: Unsupported armor or engine mass',
      );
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

/** @spec openspec/changes/establish-all-unit-data-parity/specs/protomech-unit-system/spec.md */
describe('native ProtoMech source weight verdicts', () => {
  const handler = createProtoMechHandler();
  it.each(weightOracle.rows)('$path', (reference) => {
    const content =
      reference.content ??
      weightSources.nativeValidity.rows.find(
        (row) => row.path === reference.path,
      )?.content;
    if (!content) throw new Error('Missing ' + reference.path);
    const document = new BlkParserService().parse(content);
    if (!document.success) throw new Error(JSON.stringify(document.error));
    const parsed = handler.parse(document.data.document);
    if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
    const unit = parsed.data.unit;
    expect(computeProtoWeight(unit).total).toBe(reference.total);
    expect(handler.calculateWeight(unit)).toBe(reference.total);
    const validity = handler.validate(unit);
    expect(
      !validity.errors.some((message) => message.startsWith('Weight:')),
    ).toBe(reference.correctWeight);
    if (reference.cohort === 'canonical')
      expect(validity.isValid).toBe(reference.correctEntity);
  });
});
