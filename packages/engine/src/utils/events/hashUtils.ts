/**
 * Hash Utilities
 * Cryptographic hashing for event verification.
 */

import { sha256 as sha256Pure } from 'js-sha256';

import type { IBaseEvent } from '@/types/events';

// =============================================================================
// Deterministic JSON Serialization
// =============================================================================

/**
 * Serialize an object to a deterministic JSON string.
 * Keys are sorted alphabetically to ensure consistent hashing.
 */
export function toCanonicalJson(obj: unknown): string {
  return JSON.stringify(obj, (_, value: unknown) => {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      // Sort object keys
      const record = value as Record<string, unknown>;
      return Object.keys(record)
        .sort()
        .reduce(
          (sorted, key) => {
            sorted[key] = record[key];
            return sorted;
          },
          {} as Record<string, unknown>,
        );
    }
    return value;
  });
}

// =============================================================================
// SHA-256 Hashing
// =============================================================================

/**
 * Compute SHA-256 hash of a string.
 * Prefers Web Crypto when available (browser and Node 15+); otherwise falls
 * back to the pure-JS js-sha256 implementation.
 */
export async function sha256(data: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoder = new TextEncoder();
    const dataBuffer = encoder.encode(data);
    const hashBuffer = await crypto.subtle.digest('SHA-256', dataBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
  }
  return sha256Pure(data);
}

/**
 * Synchronous SHA-256 hash. Cryptographically real — uses js-sha256 so the
 * same output is produced in browser and Node.
 */
export function sha256Sync(data: string): string {
  return sha256Pure(data);
}

// =============================================================================
// Event Hashing
// =============================================================================

/**
 * Hash a single event.
 */
export function hashEvent(event: IBaseEvent): string {
  const canonical = toCanonicalJson({
    id: event.id,
    sequence: event.sequence,
    timestamp: event.timestamp,
    category: event.category,
    type: event.type,
    payload: event.payload,
    context: event.context,
    causedBy: event.causedBy,
  });
  return sha256Sync(canonical);
}

/**
 * Hash an array of events (merkle-style).
 * Creates a combined hash of all event hashes.
 */
export function hashEvents(events: readonly IBaseEvent[]): string {
  if (events.length === 0) {
    return sha256Sync('empty');
  }

  // Hash each event
  const eventHashes = events.map(hashEvent);

  // Combine all hashes into one
  const combined = eventHashes.join('');
  return sha256Sync(combined);
}

// =============================================================================
// State Hashing
// =============================================================================

/**
 * Hash a state object for checkpoints.
 */
export function hashState<T>(state: T): string {
  const canonical = toCanonicalJson(state);
  return sha256Sync(canonical);
}
