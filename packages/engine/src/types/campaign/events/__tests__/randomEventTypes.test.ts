import {
  RandomEventCategory,
  RandomEventSeverity,
  PrisonerEventType,
  LifeEventType,
  ALL_PRISONER_EVENT_TYPES,
} from '../randomEventTypes';

describe('randomEventTypes', () => {
  // ===========================================================================
  // Enum Value Counts
  // ===========================================================================

  describe('RandomEventCategory', () => {
    it('contains expected categories', () => {
      expect(RandomEventCategory.PRISONER).toBe('prisoner');
      expect(RandomEventCategory.LIFE).toBe('life');
      expect(RandomEventCategory.CONTRACT).toBe('contract');
      expect(RandomEventCategory.HISTORICAL).toBe('historical');
    });
  });

  describe('RandomEventSeverity', () => {
    it('contains expected severities', () => {
      expect(RandomEventSeverity.MINOR).toBe('minor');
      expect(RandomEventSeverity.MAJOR).toBe('major');
      expect(RandomEventSeverity.CRITICAL).toBe('critical');
    });
  });

  describe('PrisonerEventType', () => {
    it('has exactly 30 values', () => {
      const values = Object.values(PrisonerEventType);
      expect(values).toHaveLength(30);
    });

    it('includes minor event ARGUMENT', () => {
      expect(PrisonerEventType.ARGUMENT).toBe('argument');
    });

    it('includes major event BREAKOUT', () => {
      expect(PrisonerEventType.BREAKOUT).toBe('breakout');
    });
  });

  describe('LifeEventType', () => {
    it('contains expected life events', () => {
      expect(LifeEventType.NEW_YEARS).toBe('new_years');
      expect(LifeEventType.COMING_OF_AGE).toBe('coming_of_age');
    });
  });

  describe('ALL_PRISONER_EVENT_TYPES', () => {
    it('has exactly 30 values', () => {
      expect(ALL_PRISONER_EVENT_TYPES).toHaveLength(30);
    });

    it('contains no duplicates', () => {
      const unique = new Set(ALL_PRISONER_EVENT_TYPES);
      expect(unique.size).toBe(ALL_PRISONER_EVENT_TYPES.length);
    });
  });
});
