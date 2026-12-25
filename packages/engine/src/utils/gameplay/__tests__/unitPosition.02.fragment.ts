/**
 * Unit Position Tests
 *
 * Tests for unit position management utilities.
 */

import { Facing, type IUnitPosition } from '@/types/gameplay';

import {
  getFacingName,
  getFacingAbbreviation,
  getAllUnitIds,
} from '../unitPosition';

// =============================================================================
// Test Fixtures
// =============================================================================

function createTestPosition(
  overrides: Partial<IUnitPosition> = {},
): IUnitPosition {
  return {
    unitId: 'unit-1',
    coord: { q: 0, r: 0 },
    facing: Facing.North,
    prone: false,
    ...overrides,
  };
}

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

// =============================================================================
// Position Map Tests
// =============================================================================

describe('getAllUnitIds', () => {
  it('should return empty array for empty map', () => {
    const ids = getAllUnitIds(new Map());

    expect(ids).toEqual([]);
  });

  it('should return all unit IDs', () => {
    const map = new Map(
      ['alpha', 'beta'].map((unitId) => [
        unitId,
        createTestPosition({ unitId }),
      ]),
    );

    const ids = getAllUnitIds(map);
    expect(ids.length).toBe(2);
    expect(ids).toContain('alpha');
    expect(ids).toContain('beta');
  });
});
