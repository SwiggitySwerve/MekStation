import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { UnitCategory } from '@/types/validation/UnitValidationInterfaces';
import {
  getCategoryForUnitType,
  getUnitTypesInCategory,
  isUnitTypeInCategory,
  isMechType,
  requiresMinimumHeatSinks,
  isValidUnitType,
} from '@/utils/validation/UnitCategoryMapper';

describe('UnitCategoryMapper', () => {
  describe('getCategoryForUnitType', () => {
    it('should return MECH for BATTLEMECH', () => {
      expect(getCategoryForUnitType(UnitType.BATTLEMECH)).toBe(
        UnitCategory.MECH,
      );
    });

    it('should return VEHICLE for VEHICLE', () => {
      expect(getCategoryForUnitType(UnitType.VEHICLE)).toBe(
        UnitCategory.VEHICLE,
      );
    });

    it('should return AEROSPACE for AEROSPACE', () => {
      expect(getCategoryForUnitType(UnitType.AEROSPACE)).toBe(
        UnitCategory.AEROSPACE,
      );
    });

    it('should return PERSONNEL for INFANTRY', () => {
      expect(getCategoryForUnitType(UnitType.INFANTRY)).toBe(
        UnitCategory.PERSONNEL,
      );
    });

    it('should return undefined for unknown unit type', () => {
      // oxlint-disable-next-line @typescript-eslint/no-explicit-any -- Testing invalid input handling
      expect(getCategoryForUnitType('UNKNOWN' as any)).toBeUndefined();
    });
  });

  describe('getUnitTypesInCategory', () => {
    it('should return correct unit types for MECH category', () => {
      const types = getUnitTypesInCategory(UnitCategory.MECH);
      expect(types).toContain(UnitType.BATTLEMECH);
      expect(types).toContain(UnitType.OMNIMECH);
      expect(types).toContain(UnitType.INDUSTRIALMECH);
      expect(types).toContain(UnitType.PROTOMECH);
      expect(types.length).toBe(4);
    });

    it('should return empty array for unknown category', () => {
      // oxlint-disable-next-line @typescript-eslint/no-explicit-any -- Testing invalid input handling
      expect(getUnitTypesInCategory('UNKNOWN' as any)).toEqual([]);
    });
  });

  describe('isUnitTypeInCategory', () => {
    it('should return true if type is in category', () => {
      expect(isUnitTypeInCategory(UnitType.BATTLEMECH, UnitCategory.MECH)).toBe(
        true,
      );
    });

    it('should return false if type is not in category', () => {
      expect(
        isUnitTypeInCategory(UnitType.BATTLEMECH, UnitCategory.VEHICLE),
      ).toBe(false);
    });
  });

  describe('Type check helpers', () => {
    it('isMechType should return true for mech types', () => {
      expect(isMechType(UnitType.BATTLEMECH)).toBe(true);
      expect(isMechType(UnitType.VEHICLE)).toBe(false);
    });
  });

  describe('Requirement helpers', () => {
    it('requiresMinimumHeatSinks should return true for every Mek type', () => {
      expect(requiresMinimumHeatSinks(UnitType.BATTLEMECH)).toBe(true);
      expect(requiresMinimumHeatSinks(UnitType.OMNIMECH)).toBe(true);
      expect(requiresMinimumHeatSinks(UnitType.INDUSTRIALMECH)).toBe(true);
    });
  });

  describe('Metadata helpers', () => {
    it('isValidUnitType should return true for valid types and false for invalid', () => {
      expect(isValidUnitType(UnitType.BATTLEMECH)).toBe(true);
      expect(isValidUnitType('NOT_A_TYPE')).toBe(false);
      expect(isValidUnitType(123)).toBe(false);
      expect(isValidUnitType(null)).toBe(false);
    });
  });
});
