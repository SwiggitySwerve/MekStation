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
  isBaseEvent,
} from './BaseEventInterfaces';

// Chunk and checkpoint types
export { type IEventChunk } from './ChunkInterfaces';

// Query types
export {
  type IEventQueryFilters,
  type IEventQueryOptions,
  type IEventQueryResult,
} from './QueryInterfaces';
