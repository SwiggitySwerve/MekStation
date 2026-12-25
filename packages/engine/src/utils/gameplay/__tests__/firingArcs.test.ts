/**
 * Firing Arcs Tests
 *
 * Tests for firing arc calculations based on unit facing and target position.
 */

import {
  Facing,
  FiringArc,
  type IUnitPosition,
  type IHexCoordinate,
} from '@/types/gameplay';

import { determineArc, canFireFromArc } from '../firingArcs';
import { hexAngle } from '../hexMath';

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

// =============================================================================
// Arc Determination Tests
// =============================================================================

describe('determineArc', () => {
  describe('MegaMek-aligned neighbor angles', () => {
    it('places the six adjacent directions on exact 60-degree increments', () => {
      // Pins the public hexAngle directly (not just via determineArc):
      // MegaMek IdealHex center geometry puts each adjacent hex on an
      // exact 60-degree increment from North, clockwise.
      const origin: IHexCoordinate = { q: 0, r: 0 };

      expect(hexAngle(origin, { q: 0, r: -1 })).toBe(0);
      expect(hexAngle(origin, { q: 1, r: -1 })).toBe(60);
      expect(hexAngle(origin, { q: 1, r: 0 })).toBe(120);
      expect(hexAngle(origin, { q: 0, r: 1 })).toBe(180);
      expect(hexAngle(origin, { q: -1, r: 1 })).toBe(240);
      expect(hexAngle(origin, { q: -1, r: 0 })).toBe(300);
    });

    it('places the six adjacent arc angles on exact 60-degree increments', () => {
      const attacker = createTestPosition({
        coord: { q: 0, r: 0 },
        facing: Facing.North,
      });

      expect(determineArc(attacker, { q: 0, r: -1 }).angle).toBe(0);
      expect(determineArc(attacker, { q: 1, r: -1 }).angle).toBe(60);
      expect(determineArc(attacker, { q: 1, r: 0 }).angle).toBe(120);
      expect(determineArc(attacker, { q: 0, r: 1 }).angle).toBe(180);
      expect(determineArc(attacker, { q: -1, r: 1 }).angle).toBe(240);
      expect(determineArc(attacker, { q: -1, r: 0 }).angle).toBe(300);
    });

    it('uses MegaMek boundary precedence for a north-facing unit', () => {
      const attacker = createTestPosition({
        coord: { q: 0, r: 0 },
        facing: Facing.North,
      });

      expect(determineArc(attacker, { q: 1, r: -1 }).arc).toBe(FiringArc.Front);
      expect(determineArc(attacker, { q: -1, r: 0 }).arc).toBe(FiringArc.Front);
      expect(determineArc(attacker, { q: 1, r: 0 }).arc).toBe(FiringArc.Right);
      expect(determineArc(attacker, { q: -1, r: 1 }).arc).toBe(FiringArc.Left);
    });
  });

  describe('same hex', () => {
    it('should return front arc for target in same hex', () => {
      const attacker = createTestPosition({ coord: { q: 0, r: 0 } });
      const target: IHexCoordinate = { q: 0, r: 0 };

      const result = determineArc(attacker, target);

      expect(result.arc).toBe(FiringArc.Front);
      expect(result.angle).toBe(0);
    });
  });

  describe('front arc - facing North', () => {
    const attacker = createTestPosition({
      coord: { q: 0, r: 0 },
      facing: Facing.North,
    });

    it('should detect front arc for target directly ahead', () => {
      const result = determineArc(attacker, { q: 0, r: -1 }); // North
      expect(result.arc).toBe(FiringArc.Front);
    });

    it('should detect front arc for target further ahead', () => {
      // Target directly North at distance 2
      const result = determineArc(attacker, { q: 0, r: -2 });
      expect(result.arc).toBe(FiringArc.Front);
    });

    it('should keep adjacent front-boundary hexes in the front arc', () => {
      const resultNE = determineArc(attacker, { q: 1, r: -1 }); // Northeast adjacent
      const resultNW = determineArc(attacker, { q: -1, r: 0 }); // Northwest adjacent

      expect(resultNE.arc).toBe(FiringArc.Front);
      expect(resultNW.arc).toBe(FiringArc.Front);
    });
  });

  describe('rear arc - facing North', () => {
    const attacker = createTestPosition({
      coord: { q: 0, r: 0 },
      facing: Facing.North,
    });

    it('should detect rear arc for target directly behind', () => {
      const result = determineArc(attacker, { q: 0, r: 1 }); // South
      expect(result.arc).toBe(FiringArc.Rear);
    });

    it('should detect rear arc for target further behind', () => {
      const result = determineArc(attacker, { q: 0, r: 2 }); // South at distance 2
      expect(result.arc).toBe(FiringArc.Rear);
    });

    it('should give rear/side boundary hexes to the side arcs', () => {
      const resultSE = determineArc(attacker, { q: 1, r: 0 }); // Southeast adjacent
      const resultSW = determineArc(attacker, { q: -1, r: 1 }); // Southwest adjacent

      expect(resultSE.arc).toBe(FiringArc.Right);
      expect(resultSW.arc).toBe(FiringArc.Left);
    });
  });

  describe('side arcs - facing North', () => {
    const attacker = createTestPosition({
      coord: { q: 0, r: 0 },
      facing: Facing.North,
    });

    it('should detect side arcs for targets at 90 degrees', () => {
      // Due to hex geometry, the exact positions depend on the arc boundaries
      // Testing with targets at various positions
      const rightSideResult = determineArc(attacker, { q: 2, r: -1 });
      const leftSideResult = determineArc(attacker, { q: -2, r: 1 });

      // At least one should be a side arc
      const sideArcs = [FiringArc.Left, FiringArc.Right];
      expect(
        sideArcs.includes(rightSideResult.arc) ||
          sideArcs.includes(leftSideResult.arc),
      ).toBe(true);
    });
  });

  describe('different facings', () => {
    it('should correctly determine arc for South facing', () => {
      const attacker = createTestPosition({
        coord: { q: 0, r: 0 },
        facing: Facing.South,
      });

      const frontResult = determineArc(attacker, { q: 0, r: 1 }); // South = front
      const rearResult = determineArc(attacker, { q: 0, r: -1 }); // North = rear

      expect(frontResult.arc).toBe(FiringArc.Front);
      expect(rearResult.arc).toBe(FiringArc.Rear);
    });

    it('should correctly determine arc for Southeast facing', () => {
      const attacker = createTestPosition({
        coord: { q: 0, r: 0 },
        facing: Facing.Southeast,
      });

      const frontResult = determineArc(attacker, { q: 1, r: 0 }); // Southeast = front
      expect(frontResult.arc).toBe(FiringArc.Front);
    });
  });

  describe('angle calculation', () => {
    it('should return correct angle for targets', () => {
      const attacker = createTestPosition({ coord: { q: 0, r: 0 } });

      const northResult = determineArc(attacker, { q: 0, r: -2 });
      const southResult = determineArc(attacker, { q: 0, r: 2 });

      // North should be around 0 degrees, South around 180
      expect(northResult.angle).toBeLessThan(90);
      expect(southResult.angle).toBeGreaterThan(90);
    });
  });
});

// =============================================================================
// Weapon Arc Validation Tests
// =============================================================================

describe('canFireFromArc', () => {
  describe('front-mounted weapons', () => {
    it('should fire into front arc', () => {
      expect(canFireFromArc(FiringArc.Front, FiringArc.Front)).toBe(true);
    });

    it('should not fire into other arcs', () => {
      expect(canFireFromArc(FiringArc.Front, FiringArc.Rear)).toBe(false);
      expect(canFireFromArc(FiringArc.Front, FiringArc.Left)).toBe(false);
      expect(canFireFromArc(FiringArc.Front, FiringArc.Right)).toBe(false);
    });
  });

  describe('rear-mounted weapons', () => {
    it('should fire into rear arc', () => {
      expect(canFireFromArc(FiringArc.Rear, FiringArc.Rear)).toBe(true);
    });

    it('should not fire into other arcs', () => {
      expect(canFireFromArc(FiringArc.Rear, FiringArc.Front)).toBe(false);
      expect(canFireFromArc(FiringArc.Rear, FiringArc.Left)).toBe(false);
      expect(canFireFromArc(FiringArc.Rear, FiringArc.Right)).toBe(false);
    });
  });

  describe('side-mounted weapons', () => {
    it('should fire into matching side arc', () => {
      expect(canFireFromArc(FiringArc.Left, FiringArc.Left)).toBe(true);
      expect(canFireFromArc(FiringArc.Right, FiringArc.Right)).toBe(true);
    });

    it('should not fire into non-matching arcs', () => {
      expect(canFireFromArc(FiringArc.Left, FiringArc.Right)).toBe(false);
      expect(canFireFromArc(FiringArc.Right, FiringArc.Left)).toBe(false);
      expect(canFireFromArc(FiringArc.Left, FiringArc.Front)).toBe(false);
      expect(canFireFromArc(FiringArc.Right, FiringArc.Rear)).toBe(false);
    });
  });
});

// =============================================================================
// Integration Tests
// =============================================================================

describe('firing arc integration', () => {
  it('should correctly handle a complete firing scenario', () => {
    // Mech facing North at origin
    const attacker = createTestPosition({
      coord: { q: 0, r: 0 },
      facing: Facing.North,
    });

    // Target directly ahead (front arc)
    const frontTarget: IHexCoordinate = { q: 0, r: -2 };
    const frontArc = determineArc(attacker, frontTarget);
    expect(frontArc.arc).toBe(FiringArc.Front);
    expect(canFireFromArc(FiringArc.Front, frontArc.arc)).toBe(true);

    // Target directly behind (rear arc)
    const rearTarget: IHexCoordinate = { q: 0, r: 2 };
    const rearArc = determineArc(attacker, rearTarget);
    expect(rearArc.arc).toBe(FiringArc.Rear);
    expect(canFireFromArc(FiringArc.Rear, rearArc.arc)).toBe(true);
  });

  it('should handle facing changes correctly', () => {
    const target: IHexCoordinate = { q: 0, r: -2 }; // Fixed target position

    // Same target, different facings
    const facingNorth = createTestPosition({ facing: Facing.North });
    const facingSouth = createTestPosition({ facing: Facing.South });

    const northResult = determineArc(facingNorth, target);
    const southResult = determineArc(facingSouth, target);

    // When facing North, target to the North is in front
    expect(northResult.arc).toBe(FiringArc.Front);
    // When facing South, target to the North is in rear
    expect(southResult.arc).toBe(FiringArc.Rear);
  });
});
