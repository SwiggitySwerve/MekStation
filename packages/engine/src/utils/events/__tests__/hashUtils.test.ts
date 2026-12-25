/**
 * Tests for Hash Utilities
 */

import { EventCategory, type IBaseEvent } from '@/types/events';

import { resetSequence } from '../eventFactory';
// Jest globals are available
import {
  toCanonicalJson,
  sha256Sync,
  hashEvent,
  hashState,
} from '../hashUtils';

describe('toCanonicalJson', () => {
  it('should sort object keys alphabetically', () => {
    const obj = { z: 1, a: 2, m: 3 };
    const json = toCanonicalJson(obj);
    expect(json).toBe('{"a":2,"m":3,"z":1}');
  });

  it('should handle nested objects', () => {
    const obj = { b: { z: 1, a: 2 }, a: 1 };
    const json = toCanonicalJson(obj);
    expect(json).toBe('{"a":1,"b":{"a":2,"z":1}}');
  });

  it('should preserve arrays', () => {
    const obj = { arr: [3, 1, 2], key: 'value' };
    const json = toCanonicalJson(obj);
    expect(json).toBe('{"arr":[3,1,2],"key":"value"}');
  });
});

describe('sha256Sync', () => {
  // Known SHA-256 test vectors — if these drift we've lost real crypto.
  it('matches canonical SHA-256 test vectors', () => {
    expect(sha256Sync('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    );
    expect(sha256Sync('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Sync('The quick brown fox jumps over the lazy dog')).toBe(
      'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592',
    );
  });
});

describe('hashEvent', () => {
  beforeEach(() => {
    resetSequence();
  });

  it('should produce consistent hash for same event', () => {
    const event: IBaseEvent = {
      id: 'e1',
      sequence: 1,
      timestamp: '2026-01-20T00:00:00.000Z',
      category: EventCategory.Game,
      type: 'test',
      payload: { data: 'test' },
      context: { gameId: 'g1' },
    };

    const hash1 = hashEvent(event);
    const hash2 = hashEvent(event);
    expect(hash1).toBe(hash2);
  });

  it('should produce different hash for different events', () => {
    const event1: IBaseEvent = {
      id: 'e1',
      sequence: 1,
      timestamp: '2026-01-20T00:00:00.000Z',
      category: EventCategory.Game,
      type: 'test',
      payload: {},
      context: {},
    };

    const event2: IBaseEvent = {
      id: 'e2',
      sequence: 2,
      timestamp: '2026-01-20T00:00:00.000Z',
      category: EventCategory.Game,
      type: 'test',
      payload: {},
      context: {},
    };

    expect(hashEvent(event1)).not.toBe(hashEvent(event2));
  });
});

describe('hashState', () => {
  it('should produce same hash regardless of key order', () => {
    const state1 = { a: 1, b: 2 };
    const state2 = { b: 2, a: 1 };
    expect(hashState(state1)).toBe(hashState(state2));
  });

  it('should change when a nested value changes', () => {
    const state = { units: ['u1'], summary: { eventCount: 1 } };
    const tampered = { units: ['u1'], summary: { eventCount: 999 } };
    expect(hashState(tampered)).not.toBe(hashState(state));
  });
});
