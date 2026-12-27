/**
 * Chunk Interfaces
 * Types for chunked event storage.
 */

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
