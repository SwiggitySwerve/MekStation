import {
  processLifeEvents,
  CALENDAR_CELEBRATIONS,
  _resetLifeEventCounter,
} from '@/lib/campaign/events/lifeEvents';
import {
  RandomEventCategory,
  RandomEventSeverity,
  LifeEventType,
} from '@/types/campaign/events/randomEventTypes';

describe('lifeEvents', () => {
  beforeEach(() => {
    _resetLifeEventCounter();
  });

  describe('CALENDAR_CELEBRATIONS', () => {
    it('should have exactly 4 calendar celebrations', () => {
      expect(CALENDAR_CELEBRATIONS.length).toBe(4);
    });

    it('should have New Years Day on Jan 1', () => {
      const newYears = CALENDAR_CELEBRATIONS.find(
        (c) => c.eventType === LifeEventType.NEW_YEARS,
      );
      expect(newYears).toBeDefined();
      expect(newYears?.month).toBe(1);
      expect(newYears?.day).toBe(1);
    });

    it('should have Commanders Day on Mar 15', () => {
      const commandersDay = CALENDAR_CELEBRATIONS.find(
        (c) => c.eventType === LifeEventType.COMMANDERS_DAY,
      );
      expect(commandersDay).toBeDefined();
      expect(commandersDay?.month).toBe(3);
      expect(commandersDay?.day).toBe(15);
    });

    it('should have Freedom Day on Jul 4', () => {
      const freedomDay = CALENDAR_CELEBRATIONS.find(
        (c) => c.eventType === LifeEventType.FREEDOM_DAY,
      );
      expect(freedomDay).toBeDefined();
      expect(freedomDay?.month).toBe(7);
      expect(freedomDay?.day).toBe(4);
    });

    it('should have Winter Holiday on Dec 25', () => {
      const winterHoliday = CALENDAR_CELEBRATIONS.find(
        (c) => c.eventType === LifeEventType.WINTER_HOLIDAY,
      );
      expect(winterHoliday).toBeDefined();
      expect(winterHoliday?.month).toBe(12);
      expect(winterHoliday?.day).toBe(25);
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
