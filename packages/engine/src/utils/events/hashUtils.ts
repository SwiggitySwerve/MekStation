/**
 * Hash Utilities
 * Cryptographic hashing for event verification.
 */

import { sha256 as sha256Pure } from 'js-sha256';

// Deterministic JSON Serialization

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

// SHA-256 Hashing

/**
 * Compute SHA-256 hash of a string or of raw bytes.
 * Prefers Web Crypto when available (browser and Node 15+); otherwise falls
 * back to the pure-JS js-sha256 implementation.
 */
export async function sha256(data: string | ArrayBuffer): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const dataBuffer =
      typeof data === 'string' ? new TextEncoder().encode(data) : data;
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

/** `sha256Sync` of a text that is handed over piece by piece. */
export function sha256Pieces(): {
  update(piece: string): void;
  hex(): string;
} {
  const hash = sha256Pure.create();
  return {
    update: (piece) => void hash.update(piece),
    hex: () => hash.hex(),
  };
}

// State Hashing

/**
 * Hash a state object for checkpoints.
 */
export function hashState<T>(state: T): string {
  const canonical = toCanonicalJson(state);
  return sha256Sync(canonical);
}
