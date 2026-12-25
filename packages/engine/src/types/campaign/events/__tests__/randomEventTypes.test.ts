import {
  RandomEventCategory,
  RandomEventSeverity,
  PrisonerEventType,
  LifeEventType,
  MINOR_PRISONER_EVENTS,
  MAJOR_PRISONER_EVENTS,
  ALL_PRISONER_EVENT_TYPES,
} from '../randomEventTypes';

describe('randomEventTypes', () => {
  // ===========================================================================
  // Enum Value Counts
  // ===========================================================================

  describe('RandomEventCategory', () => {
    it('has exactly 4 values', () => {
      const values = Object.values(RandomEventCategory);
      expect(values).toHaveLength(4);
    });

    it('contains expected categories', () => {
      expect(RandomEventCategory.PRISONER).toBe('prisoner');
      expect(RandomEventCategory.LIFE).toBe('life');
      expect(RandomEventCategory.CONTRACT).toBe('contract');
      expect(RandomEventCategory.HISTORICAL).toBe('historical');
    });
  });

  describe('RandomEventSeverity', () => {
    it('has exactly 3 values', () => {
      const values = Object.values(RandomEventSeverity);
      expect(values).toHaveLength(3);
    });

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
    it('has exactly 5 values', () => {
      const values = Object.values(LifeEventType);
      expect(values).toHaveLength(5);
    });

    it('contains expected life events', () => {
      expect(LifeEventType.NEW_YEARS).toBe('new_years');
      expect(LifeEventType.COMING_OF_AGE).toBe('coming_of_age');
    });
  });

  // ===========================================================================
  // Prisoner Event Classification Arrays
  // ===========================================================================

  describe('MINOR_PRISONER_EVENTS', () => {
    it('has exactly 20 values', () => {
      expect(MINOR_PRISONER_EVENTS).toHaveLength(20);
    });

    it('contains only minor events', () => {
      expect(MINOR_PRISONER_EVENTS).toContain(PrisonerEventType.ARGUMENT);
      expect(MINOR_PRISONER_EVENTS).toContain(PrisonerEventType.PHOTO);
    });

    it('does not contain major events', () => {
      expect(MINOR_PRISONER_EVENTS).not.toContain(PrisonerEventType.BREAKOUT);
      expect(MINOR_PRISONER_EVENTS).not.toContain(PrisonerEventType.RIOT);
    });
  });

  describe('MAJOR_PRISONER_EVENTS', () => {
    it('has exactly 10 values', () => {
      expect(MAJOR_PRISONER_EVENTS).toHaveLength(10);
    });

    it('contains only major events', () => {
      expect(MAJOR_PRISONER_EVENTS).toContain(PrisonerEventType.BREAKOUT);
      expect(MAJOR_PRISONER_EVENTS).toContain(PrisonerEventType.UNITED);
    });

    it('does not contain minor events', () => {
      expect(MAJOR_PRISONER_EVENTS).not.toContain(PrisonerEventType.ARGUMENT);
      expect(MAJOR_PRISONER_EVENTS).not.toContain(PrisonerEventType.SONGS);
    });
  });

  describe('ALL_PRISONER_EVENT_TYPES', () => {
    it('has exactly 30 values', () => {
      expect(ALL_PRISONER_EVENT_TYPES).toHaveLength(30);
    });

    it('is the union of minor and major events', () => {
      const combined = [...MINOR_PRISONER_EVENTS, ...MAJOR_PRISONER_EVENTS];
      expect(ALL_PRISONER_EVENT_TYPES).toEqual(combined);
    });

    it('contains no duplicates', () => {
      const unique = new Set(ALL_PRISONER_EVENT_TYPES);
      expect(unique.size).toBe(ALL_PRISONER_EVENT_TYPES.length);
    });
  });
});
