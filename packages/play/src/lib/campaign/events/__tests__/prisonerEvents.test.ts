import { createSeededRandom } from '@/lib/campaign/events/eventProbability';
import { responseCost } from '@/lib/campaign/prisoners/decisions';
import {
  RandomEventCategory,
  RandomEventSeverity,
  PrisonerEventType,
  MINOR_PRISONER_EVENTS,
  MAJOR_PRISONER_EVENTS,
  ALL_PRISONER_EVENT_TYPES,
} from '@/types/campaign/events/randomEventTypes';

import { EVENT_RESPONSES } from '../prisoner/eventResponses';
import { MAJOR_EVENT_DEFINITIONS } from '../prisoner/majorEventDefinitions';
import { MINOR_EVENT_DEFINITIONS } from '../prisoner/minorEventDefinitions';
import {
  calculatePrisonerCapacity,
  processPrisonerEvents,
  generateEventId,
  _resetEventCounter,
} from '../prisoner/prisonerEventProcessor';

beforeEach(() => {
  _resetEventCounter();
});

// =============================================================================
// calculatePrisonerCapacity
// =============================================================================

describe('calculatePrisonerCapacity', () => {
  it('returns 0 overflow for 0 prisoners', () => {
    const cap = calculatePrisonerCapacity(0);
    expect(cap.maxCapacity).toBe(100);
    expect(cap.currentPrisoners).toBe(0);
    expect(cap.overflowPercentage).toBe(0);
  });

  it('returns 0 overflow when under capacity', () => {
    const cap = calculatePrisonerCapacity(50);
    expect(cap.maxCapacity).toBe(100);
    expect(cap.currentPrisoners).toBe(50);
    expect(cap.overflowPercentage).toBe(0);
  });

  it('returns 0 overflow at exact capacity', () => {
    const cap = calculatePrisonerCapacity(100);
    expect(cap.overflowPercentage).toBe(0);
  });

  it('returns positive overflow when over capacity', () => {
    const cap = calculatePrisonerCapacity(150);
    expect(cap.overflowPercentage).toBe(0.5);
  });

  it('returns 1.0 overflow at double capacity', () => {
    const cap = calculatePrisonerCapacity(200);
    expect(cap.overflowPercentage).toBe(1.0);
  });

  it('uses custom base capacity', () => {
    const cap = calculatePrisonerCapacity(30, 50);
    expect(cap.maxCapacity).toBe(50);
    expect(cap.currentPrisoners).toBe(30);
    expect(cap.overflowPercentage).toBe(0);
  });

  it('handles 0 base capacity with prisoners', () => {
    const cap = calculatePrisonerCapacity(10, 0);
    expect(cap.overflowPercentage).toBe(1.0);
  });

  it('handles 0 base capacity with 0 prisoners', () => {
    const cap = calculatePrisonerCapacity(0, 0);
    expect(cap.overflowPercentage).toBe(0);
  });
});

// =============================================================================
// MINOR_EVENT_DEFINITIONS
// =============================================================================

describe('MINOR_EVENT_DEFINITIONS', () => {
  it('has exactly 20 entries', () => {
    expect(MINOR_EVENT_DEFINITIONS.size).toBe(20);
  });

  it('has an entry for every MINOR_PRISONER_EVENTS type', () => {
    for (const eventType of MINOR_PRISONER_EVENTS) {
      expect(MINOR_EVENT_DEFINITIONS.has(eventType)).toBe(true);
    }
  });

  it('each entry has a title, description, and something it does', () => {
    MINOR_EVENT_DEFINITIONS.forEach((def) => {
      expect(def.title).toBeTruthy();
      expect(def.description).toBeTruthy();
      expect(def.effects.length > 0 || EVENT_RESPONSES.has(def.type)).toBe(
        true,
      );
    });
  });

  it('each entry type matches its map key', () => {
    MINOR_EVENT_DEFINITIONS.forEach((def, key) => {
      expect(def.type).toBe(key);
    });
  });
});

// =============================================================================
// MAJOR_EVENT_DEFINITIONS
// =============================================================================

describe('MAJOR_EVENT_DEFINITIONS', () => {
  it('has exactly 10 entries', () => {
    expect(MAJOR_EVENT_DEFINITIONS.size).toBe(10);
  });

  it('has an entry for every MAJOR_PRISONER_EVENTS type', () => {
    for (const eventType of MAJOR_PRISONER_EVENTS) {
      expect(MAJOR_EVENT_DEFINITIONS.has(eventType)).toBe(true);
    }
  });

  it('each entry has a title, description, and something it does', () => {
    MAJOR_EVENT_DEFINITIONS.forEach((def) => {
      expect(def.title).toBeTruthy();
      expect(def.description).toBeTruthy();
      expect(def.effects.length > 0 || EVENT_RESPONSES.has(def.type)).toBe(
        true,
      );
    });
  });

  it('each entry type matches its map key', () => {
    MAJOR_EVENT_DEFINITIONS.forEach((def, key) => {
      expect(def.type).toBe(key);
    });
  });

  it('BREAKOUT has prisoner_escape effect', () => {
    const breakout = MAJOR_EVENT_DEFINITIONS.get(PrisonerEventType.BREAKOUT);
    expect(breakout).toBeDefined();
    expect(breakout!.effects.some((e) => e.type === 'prisoner_escape')).toBe(
      true,
    );
  });

  it('RIOT has prisoner_casualty effect', () => {
    const riot = MAJOR_EVENT_DEFINITIONS.get(PrisonerEventType.RIOT);
    expect(riot).toBeDefined();
    expect(riot!.effects.some((e) => e.type === 'prisoner_casualty')).toBe(
      true,
    );
  });
});

// =============================================================================
// generateEventId
// =============================================================================

describe('generateEventId', () => {
  it('generates unique IDs', () => {
    const id1 = generateEventId();
    const id2 = generateEventId();
    expect(id1).not.toBe(id2);
  });

  it('starts with evt- prefix', () => {
    const id = generateEventId();
    expect(id.startsWith('evt-')).toBe(true);
  });

  it('increments counter after reset', () => {
    _resetEventCounter();
    const id1 = generateEventId();
    expect(id1).toMatch(/evt-\d+-1$/);
    const id2 = generateEventId();
    expect(id2).toMatch(/evt-\d+-2$/);
  });
});

// =============================================================================
// processPrisonerEvents
// =============================================================================

/** Events over 200 seeds for this many prisoners on this date. */
function eventsOver(count: number, date: string) {
  return Array.from({ length: 200 }, (_, seed) =>
    processPrisonerEvents(count, new Date(date), createSeededRandom(seed)),
  ).flat();
}

describe('processPrisonerEvents', () => {
  // Monday 10 January 3025 is an event day; the 3rd is the Monday between.
  const EVENT_DAY = '3025-01-10T00:00:00.000Z';

  it('happens only every other Monday', () => {
    expect(eventsOver(400, '3025-01-03T00:00:00.000Z')).toEqual([]);
    expect(eventsOver(400, '3025-01-11T00:00:00.000Z')).toEqual([]);
    expect(eventsOver(400, EVENT_DAY).length).toBeGreaterThan(0);
  });

  it('needs 25 prisoners or more than capacity', () => {
    expect(eventsOver(24, EVENT_DAY)).toEqual([]);
    expect(eventsOver(25, EVENT_DAY).length).toBeGreaterThan(0);
  });

  it('brings major events only above 25 prisoners', () => {
    const severities = (count: number) =>
      new Set(eventsOver(count, EVENT_DAY).map(({ severity }) => severity));
    expect(severities(25)).toEqual(new Set([RandomEventSeverity.MINOR]));
    expect(severities(400)).toContain(RandomEventSeverity.MAJOR);
  });

  it('draws every listed event, and each does something or asks', () => {
    // 25 over a capacity of 1 bring a minor event every time.
    const minor = Array.from({ length: 600 }, (_, seed) =>
      processPrisonerEvents(
        25,
        new Date(EVENT_DAY),
        createSeededRandom(seed),
        1,
      ),
    ).flat();
    const events = [...minor, ...eventsOver(400, EVENT_DAY)];
    for (const event of events) {
      expect(event.category).toBe(RandomEventCategory.PRISONER);
      expect(event.timestamp).toBe(EVENT_DAY);
      expect(
        EVENT_RESPONSES.has(event.eventType) || event.effects.length > 0,
      ).toBe(true);
    }
    const drawn = new Set(events.map(({ eventType }) => eventType));
    for (const eventType of ALL_PRISONER_EVENT_TYPES)
      expect(drawn).toContain(eventType);
  });

  it('offers two or three answers, the first costing nothing', () => {
    for (const [first, ...rest] of Array.from(EVENT_RESPONSES.values())) {
      expect([1, 2]).toContain(rest.length);
      expect(responseCost(first)).toBe(0);
    }
  });
});
