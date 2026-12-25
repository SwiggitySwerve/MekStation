/**
 * UUID Utilities Tests
 *
 * Tests for UUID generation and validation.
 */

import { generateUUID, isValidUUID } from '../uuid';

// =============================================================================
// generateUUID Tests
// =============================================================================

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

  // Over plain http a browser has getRandomValues but no randomUUID.
  describe('when crypto.randomUUID is missing', () => {
    // The method sits on the object or on its prototype, depending on the host.
    const owner: object = Object.prototype.hasOwnProperty.call(
      crypto,
      'randomUUID',
    )
      ? crypto
      : Object.getPrototypeOf(crypto);
    const original = Object.getOwnPropertyDescriptor(owner, 'randomUUID');
    beforeEach(() => {
      Reflect.deleteProperty(owner, 'randomUUID');
    });
    afterEach(() => {
      if (original) Object.defineProperty(owner, 'randomUUID', original);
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

    it('produces valid ids', () => {
      expect(crypto.randomUUID).toBeUndefined();
      expect(isValidUUID(generateUUID())).toBe(true);
    });
  });
});
