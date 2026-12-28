/**
 * Hit Location Tests
 *
 * Tests for BattleTech hit location tables and damage location determination.
 */

import { FiringArc } from '@/types/gameplay';

import {
  FRONT_HIT_LOCATION_TABLE,
  LEFT_HIT_LOCATION_TABLE,
  RIGHT_HIT_LOCATION_TABLE,
  REAR_HIT_LOCATION_TABLE,
  getHitLocationTable,
  rollD6,
  roll2d6,
  createDiceRoll,
  determineHitLocation,
} from '../hitLocation';

// =============================================================================
// Hit Location Table Tests
// =============================================================================

describe.each([
  ['FRONT_HIT_LOCATION_TABLE', FRONT_HIT_LOCATION_TABLE, 'center_torso'],
  ['LEFT_HIT_LOCATION_TABLE', LEFT_HIT_LOCATION_TABLE, 'left_torso'],
  ['RIGHT_HIT_LOCATION_TABLE', RIGHT_HIT_LOCATION_TABLE, 'right_torso'],
  ['REAR_HIT_LOCATION_TABLE', REAR_HIT_LOCATION_TABLE, 'center_torso_rear'],
])('%s', (_name, table, torso) => {
  it('should have entries for all 2d6 rolls (2-12)', () => {
    for (let roll = 2; roll <= 12; roll++) {
      expect(table[roll]).toBeDefined();
    }
  });

  it(`should have ${torso} on rolls of 2 (critical) and 7`, () => {
    expect(table[2]).toBe(torso);
    expect(table[7]).toBe(torso);
  });
});

it.each([
  ['front', FRONT_HIT_LOCATION_TABLE],
  ['left', LEFT_HIT_LOCATION_TABLE],
  ['right', RIGHT_HIT_LOCATION_TABLE],
])('the %s table has head on roll of 12', (_name, table) => {
  expect(table[12]).toBe('head');
});

it('the rear table uses rear torso locations on 6 and 8', () => {
  expect(REAR_HIT_LOCATION_TABLE[6]).toBe('right_torso_rear');
  expect(REAR_HIT_LOCATION_TABLE[8]).toBe('left_torso_rear');
});

describe('getHitLocationTable', () => {
  it.each([
    [FiringArc.Front, FRONT_HIT_LOCATION_TABLE],
    [FiringArc.Left, LEFT_HIT_LOCATION_TABLE],
    [FiringArc.Right, RIGHT_HIT_LOCATION_TABLE],
    [FiringArc.Rear, REAR_HIT_LOCATION_TABLE],
  ])('should return the %s arc table', (arc, table) => {
    expect(getHitLocationTable(arc)).toBe(table);
  });
});

// =============================================================================
// Dice Rolling Tests
// =============================================================================

describe('rollD6', () => {
  it('should return values between 1 and 6', () => {
    const results = new Set<number>();
    for (let i = 0; i < 100; i++) {
      const roll = rollD6();
      expect(roll).toBeGreaterThanOrEqual(1);
      expect(roll).toBeLessThanOrEqual(6);
      results.add(roll);
    }
    // Should have seen multiple different values
    expect(results.size).toBeGreaterThan(1);
  });
});

describe('roll2d6', () => {
  it('should return total between 2 and 12', () => {
    for (let i = 0; i < 50; i++) {
      const result = roll2d6();
      expect(result.total).toBeGreaterThanOrEqual(2);
      expect(result.total).toBeLessThanOrEqual(12);
    }
  });

  it('should return two dice values', () => {
    const result = roll2d6();
    expect(result.dice).toHaveLength(2);
    expect(result.dice[0]).toBeGreaterThanOrEqual(1);
    expect(result.dice[0]).toBeLessThanOrEqual(6);
    expect(result.dice[1]).toBeGreaterThanOrEqual(1);
    expect(result.dice[1]).toBeLessThanOrEqual(6);
  });

  it('should calculate total correctly', () => {
    const result = roll2d6();
    expect(result.total).toBe(result.dice[0] + result.dice[1]);
  });
});

describe('createDiceRoll', () => {
  it('should create a roll with specified dice values', () => {
    const roll = createDiceRoll(3, 4);

    expect(roll.dice).toEqual([3, 4]);
    expect(roll.total).toBe(7);
    expect(roll.isSnakeEyes).toBe(false);
    expect(roll.isBoxcars).toBe(false);
  });

  it('should identify snake eyes', () => {
    const roll = createDiceRoll(1, 1);
    expect(roll.isSnakeEyes).toBe(true);
  });

  it('should identify boxcars', () => {
    const roll = createDiceRoll(6, 6);
    expect(roll.isBoxcars).toBe(true);
  });
});

// =============================================================================
// Hit Location Determination Tests
// =============================================================================

describe('determineHitLocation', () => {
  it('should return valid hit result for front arc', () => {
    const result = determineHitLocation(FiringArc.Front);

    expect(result.roll).toBeDefined();
    expect(result.arc).toBe(FiringArc.Front);
    expect(result.location).toBeDefined();
    expect(typeof result.isCritical).toBe('boolean');
  });

  it('should return valid hit result for all arcs', () => {
    const arcs = [
      FiringArc.Front,
      FiringArc.Left,
      FiringArc.Right,
      FiringArc.Rear,
    ];

    for (const arc of arcs) {
      const result = determineHitLocation(arc);
      expect(result.arc).toBe(arc);
      expect(result.location).toBeDefined();
    }
  });
});
