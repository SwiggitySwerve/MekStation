/**
 * UUID Utilities
 *
 * Provides consistent UUID v4 generation for unit identification.
 * UUIDs enable multi-user support and shareable unit URLs.
 */

import { itemAt } from '@/utils/indexed';

// The nil id, the all-ones id, and versions 1 to 8 with the standard variant.
const UUID_PATTERN =
  /^(?:[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}|00000000-0000-0000-0000-000000000000|ffffffff-ffff-ffff-ffff-ffffffffffff)$/i;

/**
 * Generate a new UUID v4 for unit identification.
 * randomUUID is many times faster, but a browser lacks it over plain http.
 */
export function generateUUID(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (itemAt(bytes, 6) & 0x0f) | 0x40; // version 4
  bytes[8] = (itemAt(bytes, 8) & 0x3f) | 0x80; // variant bits 10
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0'));
  return hex.join('').replace(/^(.{8})(.{4})(.{4})(.{4})/, '$1-$2-$3-$4-');
}

/**
 * Validate if a string is a valid UUID
 */
export function isValidUUID(id: string): boolean {
  return typeof id === 'string' && UUID_PATTERN.test(id);
}

/** The kinds of record a page may name itself, to ask for it if the answer is lost. */
type NamedRecord = 'pilot' | 'force' | 'encounter';

export const newRecordId = (kind: NamedRecord): string =>
  `${kind}-${generateUUID()}`;

/** Whether `id` is one `newRecordId` gives, which no other record can have. */
export const isNewRecordId = (kind: NamedRecord, id: unknown): id is string =>
  typeof id === 'string' &&
  id.startsWith(`${kind}-`) &&
  isValidUUID(id.slice(kind.length + 1));
