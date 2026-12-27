/**
 * Event Factory Functions
 * Utilities for creating events in the unified event store.
 */

import {
  type IBaseEvent,
  type ICreateEventParams,
  EventCategory,
  type IEventContext,
  type ICausedBy,
} from '@/types/events';
import { generateUUID } from '@/utils/uuid';

// Sequence Management

/**
 * Global sequence counter for event ordering. It restarts with each page load or
 * server start.
 */
let globalSequence = 0;

/**
 * Get the next sequence number.
 * Thread-safe within a single JS runtime.
 */
export function getNextSequence(): number {
  return ++globalSequence;
}

/**
 * Reset the sequence counter (for testing).
 */
export function resetSequence(value = 0): void {
  globalSequence = value;
}

// Event ID Generation

/**
 * Generate a unique event ID.
 */
export function createEventId(): string {
  return generateUUID();
}

// Event Factory

/**
 * Create a new event with all required fields.
 */
export function createEvent<T>(params: ICreateEventParams<T>): IBaseEvent<T> {
  const { category, type, payload, context, causedBy } = params;

  const event: IBaseEvent<T> = {
    id: createEventId(),
    sequence: getNextSequence(),
    timestamp: new Date().toISOString(),
    category,
    type,
    payload,
    context,
    ...(causedBy && { causedBy }),
  };

  return event;
}

/**
 * Create a campaign event (convenience wrapper).
 */
export function createCampaignEvent<T>(
  type: string,
  payload: T,
  campaignId: string,
  missionId?: string,
  additionalContext?: Partial<IEventContext>,
  causedBy?: ICausedBy,
): IBaseEvent<T> {
  return createEvent({
    category: EventCategory.Campaign,
    type,
    payload,
    context: { campaignId, missionId, ...additionalContext },
    causedBy,
  });
}
