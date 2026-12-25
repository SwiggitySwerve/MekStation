import {
  processLifeEvents,
  CALENDAR_CELEBRATIONS,
  _resetLifeEventCounter,
} from '@/lib/campaign/events/lifeEvents';
import {
  RandomEventCategory,
  RandomEventSeverity,
} from '@/types/campaign/events/randomEventTypes';

describe('lifeEvents', () => {
  beforeEach(() => {
    _resetLifeEventCounter();
  });

  describe('CALENDAR_CELEBRATIONS', () => {
    it('should have exactly 4 calendar celebrations', () => {
      expect(CALENDAR_CELEBRATIONS.length).toBe(4);
    });
  });

  describe('processLifeEvents - calendar celebrations', () => {
    it('should fire New Years Day event on Jan 1', () => {
      const events = processLifeEvents('3025-01-01');

      expect(events.length).toBe(1);
      expect(events[0].title).toBe("New Year's Day");
      expect(events[0].category).toBe(RandomEventCategory.LIFE);
      expect(events[0].severity).toBe(RandomEventSeverity.MINOR);
    });

    it('should fire Commanders Day event on Mar 15', () => {
      const events = processLifeEvents('3025-03-15');

      expect(events.length).toBe(1);
      expect(events[0].title).toBe("Commander's Day");
      expect(events[0].category).toBe(RandomEventCategory.LIFE);
      expect(events[0].severity).toBe(RandomEventSeverity.MINOR);
    });

    it('should fire Freedom Day event on Jul 4', () => {
      const events = processLifeEvents('3025-07-04');

      expect(events.length).toBe(1);
      expect(events[0].title).toBe('Freedom Day');
      expect(events[0].category).toBe(RandomEventCategory.LIFE);
      expect(events[0].severity).toBe(RandomEventSeverity.MINOR);
    });

    it('should fire Winter Holiday event on Dec 25', () => {
      const events = processLifeEvents('3025-12-25');

      expect(events.length).toBe(1);
      expect(events[0].title).toBe('Winter Holiday');
      expect(events[0].category).toBe(RandomEventCategory.LIFE);
      expect(events[0].severity).toBe(RandomEventSeverity.MINOR);
    });

    it('should return no events on a non-celebration date', () => {
      const events = processLifeEvents('3025-06-15');

      expect(events.length).toBe(0);
    });
  });

  describe('event IDs', () => {
    it('should generate unique event IDs', () => {
      const events1 = processLifeEvents('3025-01-01');
      const events2 = processLifeEvents('3025-03-15');

      const allIds = [...events1, ...events2].map((e) => e.id);
      const uniqueIds = new Set(allIds);
      expect(uniqueIds.size).toBe(allIds.length);
    });
  });
});
