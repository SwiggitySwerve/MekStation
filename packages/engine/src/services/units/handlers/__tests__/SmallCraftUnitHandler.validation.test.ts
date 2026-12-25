/**
 * SmallCraftUnitHandler Tests
 *
 * Tests for Small Craft BLK parsing and validation
 */

import {
  type SmallCraftUnitHandler,
  createSmallCraftHandler,
} from '../SmallCraftUnitHandler';
// ============================================================================
import { createMockBlkDocument } from './SmallCraftUnitHandler.test-helpers';

describe('SmallCraftUnitHandler', () => {
  let handler: SmallCraftUnitHandler;

  beforeEach(() => {
    handler = createSmallCraftHandler();
  });

  describe('validate', () => {
    it('should pass validation for valid Small Craft', () => {
      const doc = createMockBlkDocument();
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const validateResult = handler.validate(parseResult.data!.unit);
      expect(validateResult.isValid).toBe(true);
    });

    it('should allow tonnage under 100', () => {
      const doc = createMockBlkDocument({ tonnage: 80 });
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const unit = parseResult.data!.unit;
      const validateResult = handler.validate(unit);

      expect(validateResult.isValid).toBe(true);
    });

    it('should error for tonnage over 200', () => {
      const doc = createMockBlkDocument({ tonnage: 100 });
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const unit = { ...parseResult.data!.unit, tonnage: 250 };
      const validateResult = handler.validate(unit);

      expect(validateResult.isValid).toBe(false);
      expect(validateResult.errors.some((e) => e.includes('200'))).toBe(true);
    });

    it('should allow zero safe thrust', () => {
      const doc = createMockBlkDocument({ safeThrust: 1 }); // Valid for parse
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      // Manually set to 0 for validation test
      const unit = {
        ...parseResult.data!.unit,
        movement: {
          ...parseResult.data!.unit.movement,
          safeThrust: 0,
          maxThrust: 0,
        },
      };
      const validateResult = handler.validate(unit);

      expect(validateResult.isValid).toBe(true);
    });

    it('should error for zero structural integrity', () => {
      const doc = createMockBlkDocument({ structuralIntegrity: 0 });
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const validateResult = handler.validate(parseResult.data!.unit);
      expect(validateResult.isValid).toBe(false);
      expect(validateResult.errors.some((e) => e.includes('SI'))).toBe(true);
    });

    // BLKSmallCraftFile.java:77-80: the crew block is required, and 0 is read as 0.
    it('refuses a file without a crew block', () => {
      const result = handler.parse(createMockBlkDocument({ crew: undefined }));
      expect(result.success).toBe(false);
      expect(result.error?.errors).toContain(
        'Missing required BLK block <crew>',
      );
    });

    // TestSmallCraft.java:340-342: only above 25 tons is a crew required.
    it.each([
      [100, 0, true],
      [100, 1, false],
      [25, 0, false],
    ])('%i tons with a crew of %i: warns %s', (tonnage, crew, warns) => {
      const parsed = handler.parse(createMockBlkDocument({ tonnage, crew }));
      const unit = parsed.data!.unit;
      expect(unit.crew).toBe(crew);
      expect(
        handler
          .validate(unit)
          .warnings.some((w) => w.includes('no crew assigned')),
      ).toBe(warns);
    });

    it('should not judge escape capacity, which MegaMek does not check', () => {
      const doc = createMockBlkDocument({
        crew: 10,
        passengers: 20,
        escapePod: 1,
        lifeBoat: 0,
      });
      const parseResult = handler.parse(doc);
      expect(parseResult.success).toBe(true);

      const validateResult = handler.validate(parseResult.data!.unit);
      expect(
        validateResult.warnings.some((w) => w.includes('escape capacity')),
      ).toBe(false);
    });
  });
});
