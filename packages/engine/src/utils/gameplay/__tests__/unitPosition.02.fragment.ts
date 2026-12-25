/**
 * Unit Position Tests
 *
 * Tests for unit position management utilities.
 */

import { Facing } from '@/types/gameplay';

import { getFacingName, getFacingAbbreviation } from '../unitPosition';

describe('getFacingName', () => {
  it('should return correct names for all facings', () => {
    expect(getFacingName(Facing.North)).toBe('North');
    expect(getFacingName(Facing.Northeast)).toBe('Northeast');
    expect(getFacingName(Facing.Southeast)).toBe('Southeast');
    expect(getFacingName(Facing.South)).toBe('South');
    expect(getFacingName(Facing.Southwest)).toBe('Southwest');
    expect(getFacingName(Facing.Northwest)).toBe('Northwest');
  });
});

describe('getFacingAbbreviation', () => {
  it('should return correct abbreviations for all facings', () => {
    expect(getFacingAbbreviation(Facing.North)).toBe('N');
    expect(getFacingAbbreviation(Facing.Northeast)).toBe('NE');
    expect(getFacingAbbreviation(Facing.Southeast)).toBe('SE');
    expect(getFacingAbbreviation(Facing.South)).toBe('S');
    expect(getFacingAbbreviation(Facing.Southwest)).toBe('SW');
    expect(getFacingAbbreviation(Facing.Northwest)).toBe('NW');
  });
});
