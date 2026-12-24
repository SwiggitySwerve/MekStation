import { isAvailableInYear } from '@/utils/temporal/availabilityUtils';

describe('availabilityUtils', () => {
  /**
   * Create a mock temporal entity
   */
  function createEntity(introductionYear: number, extinctionYear?: number) {
    return { introductionYear, extinctionYear };
  }

  // ============================================================================
  // isAvailableInYear()
  // ============================================================================
  describe('isAvailableInYear()', () => {
    it('should return false for non-finite year', () => {
      const entity = createEntity(3025);

      expect(isAvailableInYear(entity, NaN)).toBe(false);
      expect(isAvailableInYear(entity, Infinity)).toBe(false);
    });

    it('should return false for non-finite introduction year', () => {
      const entity = createEntity(NaN);

      expect(isAvailableInYear(entity, 3025)).toBe(false);
    });

    it('should return false before introduction year', () => {
      const entity = createEntity(3025);

      expect(isAvailableInYear(entity, 3024)).toBe(false);
    });

    it('should return true on introduction year', () => {
      const entity = createEntity(3025);

      expect(isAvailableInYear(entity, 3025)).toBe(true);
    });

    it('should return true after introduction year', () => {
      const entity = createEntity(3025);

      expect(isAvailableInYear(entity, 3050)).toBe(true);
    });

    it('should return false on extinction year', () => {
      const entity = createEntity(3025, 3050);

      expect(isAvailableInYear(entity, 3050)).toBe(false);
    });

    it('should return false after extinction year', () => {
      const entity = createEntity(3025, 3050);

      expect(isAvailableInYear(entity, 3051)).toBe(false);
    });

    it('should return true within availability range', () => {
      const entity = createEntity(3025, 3050);

      expect(isAvailableInYear(entity, 3040)).toBe(true);
    });

    it('should handle entity with no extinction year', () => {
      const entity = createEntity(3025);

      expect(isAvailableInYear(entity, 4000)).toBe(true);
    });
  });
});

describe('extinction and reintroduction boundaries', () => {
  const entity = {
    introductionYear: 2751,
    extinctionYear: 2860,
    reintroductionYear: 3037,
  };
  it.each([
    [2750, false],
    [2751, true],
    [2859, true],
    [2860, false],
    [3028, false],
    [3037, true],
  ])('year %i is available: %s', (year, expected) => {
    expect(isAvailableInYear(entity, year as number)).toBe(expected);
  });
});
