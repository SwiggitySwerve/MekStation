/**
 * Chunk and Checkpoint Interfaces
 * Types for chunked event storage and checkpoints.
 */

import type { IBaseEvent } from './BaseEventInterfaces';

// =============================================================================
// Sequence Range
// =============================================================================

/**
 * A range of sequence numbers (inclusive).
 */
export interface ISequenceRange {
  /** First sequence number (inclusive) */
  readonly from: number;
  /** Last sequence number (inclusive) */
  readonly to: number;
}

/**
 * A time range for filtering events.
 */
export interface ITimeRange {
  /** Start timestamp (inclusive) */
  readonly from: string;
  /** End timestamp (inclusive) */
  readonly to: string;
}

// =============================================================================
// Chunk Summary
// =============================================================================

/**
 * Summary of events in a chunk.
 * Used for quick filtering without loading full chunk.
 */
export interface IChunkSummary {
  /** Total number of events in chunk */
  readonly eventCount: number;
  /** Map of event type to count */
  readonly eventTypes: Record<string, number>;
  /** Unit IDs involved in this chunk */
  readonly unitsInvolved: readonly string[];
  /** Pilot IDs involved in this chunk */
  readonly pilotsInvolved: readonly string[];
  /** Outcome summary (if applicable) */
  readonly outcome?: {
    readonly type: 'victory' | 'defeat' | 'draw' | 'incomplete';
    readonly reason?: string;
  };
}

// =============================================================================
// Event Chunk
// =============================================================================

/**
 * A chunk of events, typically aligned to mission boundaries.
 */
export interface IEventChunk {
  /** Unique chunk ID */
  readonly chunkId: string;
  /** Campaign this chunk belongs to (if any) */
  readonly campaignId?: string;
  /** Sequence range of events in this chunk */
  readonly sequenceRange: ISequenceRange;
  /** Time range of events in this chunk */
  readonly timeRange: ITimeRange;
  /** Events in this chunk */
  readonly events: readonly IBaseEvent[];
  /** Summary of chunk contents */
  readonly summary: IChunkSummary;
  /** SHA-256 hash of the chunk contents */
  readonly hash: string;
  /** Hash of the previous chunk (for chain verification) */
  readonly previousHash: string | null;
}

// =============================================================================
// Checkpoint
// =============================================================================

// =============================================================================
// Campaign Manifest
// =============================================================================

// =============================================================================
// Factory Function Types
// =============================================================================

// =============================================================================
// Type Guards
// =============================================================================
