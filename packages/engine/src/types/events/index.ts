/**
 * Events Types Index
 * Re-exports all event-related types.
 */

// Base event types
export {
  EventCategory,
  type IEventContext,
  type ICausedBy,
  type IBaseEvent,
  type ICreateEventParams,
} from './BaseEventInterfaces';

// Query types
export {
  type IEventQueryFilters,
  type IEventQueryOptions,
  type IEventQueryResult,
} from './QueryInterfaces';
