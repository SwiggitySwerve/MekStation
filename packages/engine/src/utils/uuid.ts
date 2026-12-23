/**
 * UUID Utilities
 *
 * Provides consistent UUID v4 generation for unit identification.
 * UUIDs enable multi-user support and shareable unit URLs.
 */

import { v4 as uuidv4, validate as uuidValidate } from 'uuid';

/**
 * Generate a new UUID v4 for unit identification
 */
export function generateUUID(): string {
  return uuidv4();
}

/**
 * Validate if a string is a valid UUID
 */
export function isValidUUID(id: string): boolean {
  return uuidValidate(id);
}
