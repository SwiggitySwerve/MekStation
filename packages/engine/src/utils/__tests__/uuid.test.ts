/**
 * UUID Utilities Tests
 *
 * Tests for UUID generation and validation.
 */

import { generateUUID, isValidUUID } from '../uuid';

// =============================================================================
// generateUUID Tests
// =============================================================================

describe('generateUUID', () => {
  it('should generate a valid UUID v4 format', () => {
    const uuid = generateUUID();
    // UUID v4 format: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
    const uuidV4Pattern =
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(uuid).toMatch(uuidV4Pattern);
  });

  it('should generate unique UUIDs', () => {
    const uuids = new Set<string>();
    for (let i = 0; i < 100; i++) {
      uuids.add(generateUUID());
    }
    // All 100 should be unique
    expect(uuids.size).toBe(100);
  });

  it('should generate UUIDs of correct length', () => {
    const uuid = generateUUID();
    // Standard UUID length with hyphens: 36 characters
    expect(uuid.length).toBe(36);
  });
});

// =============================================================================
// isValidUUID Tests
// =============================================================================

describe('isValidUUID', () => {
  it('should return true for valid UUIDs', () => {
    expect(isValidUUID('550e8400-e29b-41d4-a716-446655440000')).toBe(true);
    expect(isValidUUID('6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe(true);
    expect(isValidUUID(generateUUID())).toBe(true);
  });

  it('should return false for invalid UUIDs', () => {
    expect(isValidUUID('')).toBe(false);
    expect(isValidUUID('not-a-uuid')).toBe(false);
    expect(isValidUUID('550e8400-e29b-41d4-a716')).toBe(false);
    expect(isValidUUID('550e8400-e29b-41d4-a716-446655440000-extra')).toBe(
      false,
    );
  });

  it('should return false for UUIDs with invalid characters', () => {
    expect(isValidUUID('550e8400-e29b-41d4-a716-44665544000g')).toBe(false);
    expect(isValidUUID('xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx')).toBe(false);
  });
});

// =============================================================================
// Format and platform Tests
// =============================================================================

describe('generateUUID bytes', () => {
  it('sets version 4 and the variant bits over many ids, without repeats', () => {
    const ids = Array.from({ length: 5000 }, () => generateUUID());
    for (const id of ids) {
      expect(id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
    }
    expect(new Set(ids).size).toBe(ids.length);
  });

  it.each([
    [0x00, '00000000-0000-4000-8000-000000000000'],
    [0xff, 'ffffffff-ffff-4fff-bfff-ffffffffffff'],
  ])('formats random bytes of %d as %s', (byte, expected) => {
    const spy = jest
      .spyOn(globalThis.crypto, 'getRandomValues')
      .mockImplementation(<T extends ArrayBufferView | null>(array: T): T => {
        if (array instanceof Uint8Array) array.fill(byte);
        return array;
      });
    try {
      expect(generateUUID()).toBe(expected);
    } finally {
      spy.mockRestore();
    }
  });

  // Over plain http a browser has getRandomValues but no randomUUID.
  it('produces ids when crypto.randomUUID is missing', () => {
    // The method sits on the object or on its prototype, depending on the host.
    const owner: object = Object.prototype.hasOwnProperty.call(
      crypto,
      'randomUUID',
    )
      ? crypto
      : Object.getPrototypeOf(crypto);
    const original = Object.getOwnPropertyDescriptor(owner, 'randomUUID');
    Reflect.deleteProperty(owner, 'randomUUID');
    try {
      expect(crypto.randomUUID).toBeUndefined();
      expect(isValidUUID(generateUUID())).toBe(true);
    } finally {
      if (original) Object.defineProperty(owner, 'randomUUID', original);
    }
  });
});

describe('isValidUUID versions and forms', () => {
  it.each([
    '00000000-0000-0000-0000-000000000000',
    'ffffffff-ffff-ffff-ffff-ffffffffffff',
    'FFFFFFFF-FFFF-FFFF-FFFF-FFFFFFFFFFFF',
    '550E8400-E29B-41D4-A716-446655440000',
    ...[1, 2, 3, 4, 5, 6, 7, 8].map(
      (version) => `550e8400-e29b-${version}1d4-a716-446655440000`,
    ),
  ])('accepts %s', (id) => {
    expect(isValidUUID(id)).toBe(true);
  });

  it.each([
    '550e8400-e29b-01d4-a716-446655440000',
    '550e8400-e29b-91d4-a716-446655440000',
    '550e8400-e29b-41d4-7716-446655440000',
    '550e8400-e29b-41d4-c716-446655440000',
  ])('rejects version or variant in %s', (id) => {
    expect(isValidUUID(id)).toBe(false);
  });

  it('returns false for a value that is not a string', () => {
    // Callers pass parsed JSON and route parameters, which can be anything.
    const values: unknown[] = [
      undefined,
      null,
      42,
      ['550e8400-e29b-41d4-a716-446655440000'],
    ];
    for (const value of values) {
      expect(isValidUUID(value as string)).toBe(false);
    }
  });
});

// =============================================================================
// Integration Tests
// =============================================================================

describe('UUID Integration', () => {
  it('should validate generated UUIDs', () => {
    // Every generated UUID should be valid
    for (let i = 0; i < 10; i++) {
      const uuid = generateUUID();
      expect(isValidUUID(uuid)).toBe(true);
    }
  });
});
