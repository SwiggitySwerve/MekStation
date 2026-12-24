import type {
  IRandomEvent,
  RandomFn,
} from '@/types/campaign/events/randomEventTypes';

import { selectRandomEvent } from '@/lib/campaign/events/eventProbability';
import {
  RandomEventCategory,
  RandomEventSeverity,
  MINOR_PRISONER_EVENTS,
  MAJOR_PRISONER_EVENTS,
  type PrisonerEventType,
} from '@/types/campaign/events/randomEventTypes';

import type { IPrisonerEventDefinition } from './minorEventDefinitions';

import { EVENT_RESPONSES } from './eventResponses';
import { MAJOR_EVENT_DEFINITIONS } from './majorEventDefinitions';
import { MINOR_EVENT_DEFINITIONS } from './minorEventDefinitions';

/** Below this many, and within capacity, nothing happens (PrisonerEventManager.java:76). */
const MINIMUM_PRISONER_COUNT = 25;

export interface IPrisonerCapacity {
  readonly maxCapacity: number;
  readonly currentPrisoners: number;
  readonly overflowPercentage: number;
}

export function calculatePrisonerCapacity(
  prisonerCount: number,
  baseCapacity: number = 100,
): IPrisonerCapacity {
  return {
    maxCapacity: baseCapacity,
    currentPrisoners: prisonerCount,
    overflowPercentage:
      baseCapacity > 0
        ? Math.max(0, (prisonerCount - baseCapacity) / baseCapacity)
        : prisonerCount > 0
          ? 1.0
          : 0,
  };
}

let eventCounter = 0;

export function generateEventId(): string {
  return `evt-${Date.now()}-${++eventCounter}`;
}

export function _resetEventCounter(): void {
  eventCounter = 0;
}

export interface IPrisonerEvent extends IRandomEvent {
  readonly eventType: PrisonerEventType;
}

function createPrisonerEvent(
  def: IPrisonerEventDefinition,
  severity: RandomEventSeverity,
  timestamp: string,
): IPrisonerEvent {
  return {
    id: generateEventId(),
    eventType: def.type,
    category: RandomEventCategory.PRISONER,
    severity,
    title: def.title,
    description: def.description,
    effects: def.effects,
    timestamp,
  };
}

/** Every other Monday. MekHQ uses even calendar weeks (PrisonerEventManager.java:146). */
export function isPrisonerEventDay(date: Date): boolean {
  return (
    date.getUTCDay() === 1 &&
    Math.floor(date.getTime() / (7 * 86_400_000)) % 2 === 0
  );
}

/**
 * Only events that change something, or ask for an answer, are drawn; a notice
 * alone is left out.
 */
const withEffects = <T extends PrisonerEventType>(
  types: readonly T[],
  definitions: ReadonlyMap<PrisonerEventType, IPrisonerEventDefinition>,
): IPrisonerEventDefinition[] =>
  types.flatMap((type) => {
    const def = definitions.get(type);
    return def &&
      (EVENT_RESPONSES.has(type) ||
        def.effects.some(({ type: kind }) => kind !== 'notification'))
      ? [def]
      : [];
  });

/**
 * The fortnightly check (PrisonerEventManager.java:520-563, e7adc2c): nothing
 * under 25 prisoners and within capacity; otherwise a d50 under the overflow
 * percentage (or a 0) brings an event, and a second such roll with more than
 * 25 makes it a major one. The caller passes the capacity (prisonerCapacity).
 */
export function processPrisonerEvents(
  prisonerCount: number,
  date: Date,
  random: RandomFn,
  baseCapacity: number = 100,
): IPrisonerEvent[] {
  if (prisonerCount === 0 || !isPrisonerEventDay(date)) return [];
  const overflow = Math.round(
    calculatePrisonerCapacity(prisonerCount, baseCapacity).overflowPercentage *
      100,
  );
  if (overflow <= 0 && prisonerCount < MINIMUM_PRISONER_COUNT) return [];
  const hits = () => {
    const roll = Math.floor(random() * 50);
    return roll === 0 || roll < overflow;
  };
  if (!hits()) return [];
  const major = prisonerCount > MINIMUM_PRISONER_COUNT && hits();
  const def = selectRandomEvent(
    major
      ? withEffects(MAJOR_PRISONER_EVENTS, MAJOR_EVENT_DEFINITIONS)
      : withEffects(MINOR_PRISONER_EVENTS, MINOR_EVENT_DEFINITIONS),
    random,
  );
  return [
    createPrisonerEvent(
      def,
      major ? RandomEventSeverity.MAJOR : RandomEventSeverity.MINOR,
      date.toISOString(),
    ),
  ];
}
