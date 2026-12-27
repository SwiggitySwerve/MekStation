import { describe, expect, it } from '@jest/globals';

import {
  calculateImmobileModifier,
  calculatePartialCoverModifier,
} from './toHit.test-helpers';

describe('calculateImmobileModifier', () => {
  it('should return null when target is not immobile', () => {
    const modifier = calculateImmobileModifier(false);
    expect(modifier).toBeNull();
  });

  it('should return -4 when target is immobile', () => {
    expect(calculateImmobileModifier(true)).toMatchObject({
      value: -4,
      source: 'other',
      name: expect.stringContaining('Immobile'),
      description: expect.stringContaining('-4'),
    });
  });
});

describe('calculatePartialCoverModifier', () => {
  it('should return null when target is not in partial cover', () => {
    const modifier = calculatePartialCoverModifier(false);
    expect(modifier).toBeNull();
  });

  it('should return +1 when target is in partial cover', () => {
    expect(calculatePartialCoverModifier(true)).toMatchObject({
      value: 1,
      source: 'terrain',
      name: expect.stringContaining('Cover'),
      description: expect.stringContaining('+1'),
    });
  });
});
