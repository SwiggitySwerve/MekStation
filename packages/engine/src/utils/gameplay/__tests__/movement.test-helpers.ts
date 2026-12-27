import { describe, it, expect } from '@jest/globals';

import {
  type IUnitPosition,
  MovementType,
  Facing,
  type IHexGrid,
  type IHexCoordinate,
  type IMovementCapability,
} from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { DEFAULT_ENVIRONMENTAL_CONDITIONS } from '@/utils/gameplay/environmentalModifiers';
import { createHexGrid, placeUnit } from '@/utils/gameplay/hexGrid';
import {
  applyActiveMPBoosters,
  calculateRunMP,
  createMovementCapability,
  getMaxMP,
  calculateMovementHeat,
  calculateTMM,
  validateMovement,
  getValidDestinations,
  calculateAttackerMovementModifier,
  findPath,
  getHexMovementCost,
} from '@/utils/gameplay/movement';

import { setHex as setHexTerrain } from '../movement/__tests__/reachable.test-helpers';

describe('movement', () => {
  const grid = createHexGrid({ radius: 5 });
  const position: IUnitPosition = {
    unitId: 'test',
    coord: { q: 0, r: 0 },
    facing: Facing.North,
    prone: false,
  };

  // =========================================================================
  // Movement Point Calculations
  // =========================================================================

  describe('calculateRunMP()', () => {
    it('should calculate run MP as ceil(walk * 1.5)', () => {
      expect(calculateRunMP(4)).toBe(6); // 4 * 1.5 = 6
      expect(calculateRunMP(5)).toBe(8); // 5 * 1.5 = 7.5 -> 8
      expect(calculateRunMP(6)).toBe(9); // 6 * 1.5 = 9
      expect(calculateRunMP(3)).toBe(5); // 3 * 1.5 = 4.5 -> 5
    });

    it('clamps nonpositive walk MP to 0 (MegaMek 48fcb2f64 Mek.java:1761)', () => {
      expect(calculateRunMP(0)).toBe(0);
      expect(calculateRunMP(-1)).toBe(0);
    });
  });

  describe('applyActiveMPBoosters()', () => {
    it('doubles run MP when either MASC or Supercharger is active', () => {
      const cap = createMovementCapability(4, 0);
      const doubled = { walkMP: 4, runMP: 8, jumpMP: 0 };

      expect(applyActiveMPBoosters(cap, true, false)).toMatchObject(doubled);
      expect(applyActiveMPBoosters(cap, false, true)).toMatchObject(doubled);
    });

    it('uses ceil(walk MP * 2.5) when MASC and Supercharger are both active', () => {
      expect(
        applyActiveMPBoosters(createMovementCapability(5, 0), true, true),
      ).toMatchObject({
        walkMP: 5,
        runMP: 13,
        jumpMP: 0,
      });
    });
  });

  describe('createMovementCapability()', () => {
    it('should create capability with calculated run MP', () => {
      const cap = createMovementCapability(4, 4);
      expect(cap.walkMP).toBe(4);
      expect(cap.runMP).toBe(6);
      expect(cap.jumpMP).toBe(4);
    });

    it('should default jump MP to 0', () => {
      const cap = createMovementCapability(5);
      expect(cap.jumpMP).toBe(0);
    });
  });

  describe('getMaxMP()', () => {
    it('should return correct MP for movement type', () => {
      const cap = createMovementCapability(4, 4);

      expect(getMaxMP(cap, MovementType.Stationary)).toBe(0);
      expect(getMaxMP(cap, MovementType.Walk)).toBe(4);
      expect(getMaxMP(cap, MovementType.Run)).toBe(6);
      expect(getMaxMP(cap, MovementType.Jump)).toBe(4);
    });

    // Audit 2026-06-09 C-1: heat reduces WALK MP only; run MP is re-derived
    // from the heat-adjusted walk (MegaMek BipedMek.getWalkMP `mp -= heat/5`,
    // Entity.getRunMP `ceil(walk * 1.5)`) — never subtracted from raw run MP.
    // Audit 2026-06-09 C-2: jump MP is heat-immune (Mek.getJumpMP has no heat
    // term). The old expectations (run 8-3=5, jump 4-3=1) pinned the wrong
    // pre-fix subtraction behavior.
    it('applies heat penalty to walk and re-derives run; jump is heat-immune', () => {
      const cap = { walkMP: 5, runMP: 8, jumpMP: 4 };

      // Heat 15 → penalty 3: walk 5→2, run = ceil(2 * 1.5) = 3 (NOT 8-3=5)
      expect(getMaxMP(cap, MovementType.Walk, 3)).toBe(2);
      expect(getMaxMP(cap, MovementType.Run, 3)).toBe(3);
      expect(getMaxMP(cap, MovementType.Jump, 3)).toBe(4);

      // No penalty when heat < 5
      expect(getMaxMP(cap, MovementType.Walk, 0)).toBe(5);
      expect(getMaxMP(cap, MovementType.Run, 0)).toBe(8);
    });

    // Audit 2026-06-09 C-1 worked example: walk 5 / run 8 / heat 10 →
    // penalty 2 → walk 3, run = ceil(3 * 1.5) = 5 (NOT 8 - 2 = 6).
    it('locks the C-1 worked example: walk 5/run 8/heat 10 → run 5', () => {
      const cap = { walkMP: 5, runMP: 8, jumpMP: 0 };

      expect(getMaxMP(cap, MovementType.Walk, 2)).toBe(3);
      expect(getMaxMP(cap, MovementType.Run, 2)).toBe(5);
      expect(getMaxMP(cap, MovementType.Evade, 2)).toBe(5);
    });

    // Audit 2026-06-09 C-1: sprint also derives from heat-adjusted walk
    // (MegaMek Mek.getSprintMP = getWalkMP(setting) * 2 without boosters).
    it('derives sprint MP from heat-adjusted walk', () => {
      const cap = { walkMP: 5, runMP: 8, jumpMP: 0 };

      // penalty 2 → walk 3 → sprint 3 * 2 = 6 (NOT 10 - 2 = 8)
      expect(getMaxMP(cap, MovementType.Sprint, 2)).toBe(6);
    });

    // Audit 2026-06-09 C-1: MASC/Supercharger-boosted capabilities keep their
    // booster formula family under heat — MegaMek computes boosted run MP from
    // the heat-adjusted walk (Mek.getRunMP → MPBoosters.calculateRunMP(walk)).
    it('preserves MP-booster derivation under heat', () => {
      // Single active booster: run = walk * 2
      const boosted = { walkMP: 5, runMP: 10, jumpMP: 0 };
      // penalty 2 → walk 3 → run 3 * 2 = 6 (NOT 10 - 2 = 8)
      expect(getMaxMP(boosted, MovementType.Run, 2)).toBe(6);
    });

    it('clamps effective walk/run MP at 0 (never negative); jump unaffected', () => {
      const cap = { walkMP: 3, runMP: 5, jumpMP: 2 };

      // Huge penalty → walk/run 0, not negative.
      expect(getMaxMP(cap, MovementType.Walk, 10)).toBe(0);
      expect(getMaxMP(cap, MovementType.Run, 10)).toBe(0);
      // Audit 2026-06-09 C-2: jump MP is heat-immune (was pinned to 0 pre-fix).
      expect(getMaxMP(cap, MovementType.Jump, 10)).toBe(2);
    });
  });

  // =========================================================================
  // Heat Generation
  // =========================================================================

  describe('calculateMovementHeat()', () => {
    it('should return 0 for stationary', () => {
      expect(calculateMovementHeat(MovementType.Stationary, 0)).toBe(0);
    });

    it('should return 1 for walking', () => {
      expect(calculateMovementHeat(MovementType.Walk, 4)).toBe(1);
    });

    it('should return 2 for running', () => {
      expect(calculateMovementHeat(MovementType.Run, 6)).toBe(2);
    });

    it('should return max(hexes, 3) for jumping', () => {
      expect(calculateMovementHeat(MovementType.Jump, 2)).toBe(3);
      expect(calculateMovementHeat(MovementType.Jump, 4)).toBe(4);
      expect(calculateMovementHeat(MovementType.Jump, 6)).toBe(6);
    });

    it('should subtract Partial Wing bonus from jump heat before the floor', () => {
      expect(
        calculateMovementHeat(MovementType.Jump, 5, {
          partialWingJumpBonus: 2,
        }),
      ).toBe(3);
      expect(
        calculateMovementHeat(MovementType.Jump, 8, {
          partialWingJumpBonus: 2,
        }),
      ).toBe(6);
    });

    // Audit 2026-06-09 B-3: the old union 3rd parameter forced callers to
    // choose between the motive-mode gate and the Partial Wing bonus. Both
    // must apply from a single call so projection and engine agree.
    it('applies the motive-mode gate and the Partial Wing bonus together', () => {
      expect(
        calculateMovementHeat(MovementType.Jump, 8, {
          movementMode: 'tracked',
          partialWingJumpBonus: 2,
        }),
      ).toBe(0);
      expect(
        calculateMovementHeat(MovementType.Jump, 8, {
          movementHeatProfile: 'mek',
          partialWingJumpBonus: 2,
        }),
      ).toBe(6);
      expect(
        calculateMovementHeat(MovementType.Walk, 4, { movementMode: 'hover' }),
      ).toBe(0);
      expect(
        calculateMovementHeat(MovementType.Walk, 4, {
          movementHeatProfile: 'none',
        }),
      ).toBe(0);
    });
  });

  // =========================================================================
  // Target Movement Modifier (TMM)
  // =========================================================================

  describe('calculateTMM()', () => {
    it('should return 0 for stationary', () => {
      expect(calculateTMM(MovementType.Stationary, 0)).toBe(0);
    });

    // MegaMek 48fcb2f64 `compute/Compute.java:3099-3146`.
    it('should give no modifier for 1-2 hexes', () => {
      expect(calculateTMM(MovementType.Walk, 1)).toBe(0);
      expect(calculateTMM(MovementType.Walk, 2)).toBe(0);
    });

    it('should use the standard brackets 3-4, 5-6, 7-9, 10-17', () => {
      expect(calculateTMM(MovementType.Walk, 5)).toBe(2);
      expect(calculateTMM(MovementType.Walk, 6)).toBe(2);
      expect(calculateTMM(MovementType.Walk, 10)).toBe(4);
      expect(calculateTMM(MovementType.Walk, 11)).toBe(4);
    });

    it('should add +1 for jumping', () => {
      expect(calculateTMM(MovementType.Jump, 3)).toBe(2); // 1 + 1
      expect(calculateTMM(MovementType.Jump, 6)).toBe(3); // 2 + 1
    });
  });

  // =========================================================================
  // Movement Validation
  // =========================================================================

  describe('validateMovement()', () => {
    const capability = createMovementCapability(4, 4);
    const walkRequest = {
      grid,
      position,
      newFacing: Facing.North,
      movementType: MovementType.Walk,
      capability,
    };
    const heatCapability = { walkMP: 5, runMP: 8, jumpMP: 0 };

    it('should validate movement within range', () => {
      const result = validateMovement({
        ...walkRequest,
        destination: { q: 0, r: -2 },
      });

      expect(result.valid).toBe(true);
      expect(result.mpCost).toBe(2);
    });

    it('should reject voluntary movement for stuck units', () => {
      const result = validateMovement({
        ...walkRequest,
        position: { ...position, isStuck: true },
        destination: { q: 0, r: -1 },
      });

      expect(result.valid).toBe(false);
      expect(result.error).toContain('stuck');
      expect(result.mpCost).toBe(0);
    });

    it('should reject movement outside grid bounds', () => {
      const result = validateMovement({
        ...walkRequest,
        destination: { q: 10, r: 0 },
      });

      expect(result.valid).toBe(false);
      expect(result.error).toContain('outside map bounds');
    });

    it('should reject movement beyond MP range', () => {
      const result = validateMovement({
        ...walkRequest,
        destination: { q: 5, r: 0 },
      });

      expect(result.valid).toBe(false);
      expect(result.error).toContain('max range');
    });

    it('should reject jump movement without jump jets', () => {
      const noJumpCap = createMovementCapability(4, 0);
      const result = validateMovement({
        ...walkRequest,
        destination: { q: 2, r: 0 },
        movementType: MovementType.Jump,
        capability: noJumpCap,
      });

      expect(result.valid).toBe(false);
      expect(result.error).toContain('cannot jump');
    });

    it('should reject movement to occupied hex', () => {
      const gridWithUnit = placeUnit(grid, { q: 2, r: 0 }, 'blocker');
      const result = validateMovement({
        ...walkRequest,
        grid: gridWithUnit,
        destination: { q: 2, r: 0 },
      });

      expect(result.valid).toBe(false);
      expect(result.error).toContain('occupied');
    });

    // Task 7.3 (wire-heat-generation-and-effects):
    // validateMovement with currentHeat=15 (penalty 3) + walkMP=5
    // caps effective walkMP at 2 — distance 3 must fail.
    it('rejects walk distance > effective MP when heat penalty applies', () => {
      const pos = { ...position, unitId: 'hot' };

      // Distance 3 should fail at heat 15 (effective walk=2)
      const fail = validateMovement({
        grid,
        position: pos,
        destination: { q: 3, r: 0 },
        newFacing: Facing.North,
        movementType: MovementType.Walk,
        capability: heatCapability,
        currentHeat: 15, // currentHeat
      });
      expect(fail.valid).toBe(false);
      expect(fail.error).toContain('max range');
      // Error should mention the reduced max, not the raw max
      expect(fail.error).toContain('2');

      // Straight-ahead distance 2 should still succeed.
      const ok = validateMovement({
        grid,
        position: pos,
        destination: { q: 0, r: -2 },
        newFacing: Facing.North,
        movementType: MovementType.Walk,
        capability: heatCapability,
        currentHeat: 15,
      });
      expect(ok.valid).toBe(true);
    });

    it('accepts walk distance when heat penalty is zero', () => {
      const pos = { ...position, unitId: 'cold' };

      const ok = validateMovement({
        grid,
        position: pos,
        destination: { q: 0, r: -4 },
        newFacing: Facing.North,
        movementType: MovementType.Walk,
        capability: heatCapability,
        currentHeat: 0,
      });
      expect(ok.valid).toBe(true);
    });

    // Audit 2026-06-09 C-2: jump MP is heat-immune (MegaMek Mek.getJumpMP has
    // no heat term) — a heat-15 unit with jump 4 still validates a 3-hex jump.
    // The environmental branch must not subtract the heat penalty either:
    // gravity and wind are the only jump modifiers.
    it.each([
      ['hot-jumper', {}],
      [
        'hot-jumper-env',
        // gravity 1.0, wind none
        { environmentalConditions: DEFAULT_ENVIRONMENTAL_CONDITIONS },
      ],
    ])(
      'validates jump distance against heat-immune jump MP (%s)',
      (unitId, conditions) => {
        const ok = validateMovement({
          grid,
          position: { ...position, unitId },
          destination: { q: 3, r: 0 },
          newFacing: Facing.North,
          movementType: MovementType.Jump,
          capability: { walkMP: 5, runMP: 8, jumpMP: 4 },
          currentHeat: 15, // penalty 3, which must NOT reduce jump MP
          ...conditions,
        });
        expect(ok.valid).toBe(true);
      },
    );

    const jumpTwoHexes = (unitId: string, jumpGrid: IHexGrid) =>
      validateMovement({
        grid: jumpGrid,
        position: { ...position, unitId },
        destination: { q: 2, r: 0 },
        newFacing: Facing.North,
        movementType: MovementType.Jump,
        capability: { walkMP: 5, runMP: 8, jumpMP: 4 },
      });

    // Audit 2026-06-09 C-13: the simulation runner validates bot moves solely
    // through validateMovement, whose Jump branch skipped the terrain gates
    // the reachability projection (reachable.ts) already enforces — bots
    // could jump onto elevation rises above jump MP. MegaMek marks such jump
    // steps illegal (MovePath jump path elevation helpers; MoveStep
    // elevation-change legality).
    it('rejects a jump onto an elevation rise above effective jump MP', () => {
      let jumpGrid = createHexGrid({ radius: 5 });
      jumpGrid = setHexTerrain(jumpGrid, { q: 2, r: 0 }, 'clear', 5);
      const blocked = jumpTwoHexes('jumper', jumpGrid);
      expect(blocked.valid).toBe(false);
      expect(blocked.error).toContain('Jump elevation rise');
    });

    // Audit 2026-06-09 C-13: intervening terrain above the jump clearance
    // (origin elevation + effective jump MP) must also block the jump, just
    // like the reachability projection's getJumpClearanceBlockedReason gate.
    it('rejects a jump over intervening terrain above jump clearance', () => {
      let jumpGrid = createHexGrid({ radius: 5 });
      jumpGrid = setHexTerrain(jumpGrid, { q: 1, r: 0 }, 'clear', 6);
      const blocked = jumpTwoHexes('jumper-clearance', jumpGrid);
      expect(blocked.valid).toBe(false);
      expect(blocked.error).toContain('exceeds jump clearance');
    });

    // Audit 2026-06-09 C-13: legal jumps stay legal — clearing terrain at or
    // below the jump clearance and landing within the elevation budget.
    it('still validates a legal jump over lower intervening terrain', () => {
      let jumpGrid = createHexGrid({ radius: 5 });
      jumpGrid = setHexTerrain(jumpGrid, { q: 1, r: 0 }, 'clear', 3);
      jumpGrid = setHexTerrain(jumpGrid, { q: 2, r: 0 }, 'clear', 2);
      const ok = jumpTwoHexes('jumper-legal', jumpGrid);
      expect(ok.valid).toBe(true);
      expect(ok.mpCost).toBe(2);
    });

    // Audit 2026-06-09 B-3: validateMovement used to forward only the
    // Partial Wing bonus to calculateMovementHeat, dropping the motive-mode
    // gate — hover/tracked units were charged Mek walk heat. MegaMek's base
    // Entity movement heat is 0; only Meks override it.
    it('generates no Mek movement heat for non-Mek motive modes', () => {
      const hoverCap: IMovementCapability = {
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        movementMode: 'hover',
      };
      const result = validateMovement({
        grid,
        position,
        destination: { q: 0, r: -2 },
        newFacing: Facing.North,
        movementType: MovementType.Walk,
        capability: hoverCap,
      });

      expect(result.valid).toBe(true);
      expect(result.heatGenerated).toBe(0);
    });

    // Regression pin: the Partial Wing jump-heat reduction must survive the
    // options-object refactor (jump 5 − bonus 2 → max(3, 3) = 3 heat).
    it('keeps the Partial Wing jump-heat reduction for Mek jumps', () => {
      const wingCap: IMovementCapability = {
        walkMP: 4,
        runMP: 6,
        jumpMP: 6,
        partialWingJumpBonus: 2,
      };
      const result = validateMovement({
        grid,
        position,
        destination: { q: 0, r: -5 },
        newFacing: Facing.North,
        movementType: MovementType.Jump,
        capability: wingCap,
      });

      expect(result.valid).toBe(true);
      expect(result.heatGenerated).toBe(3);
    });

    // Audit 2026-06-09 B-4: validateMovement used to path with the plain
    // walk/run mapping while the reachability projection honored
    // capability.movementMode — hover units crossing depth-1 water were
    // charged the Mek water surcharge and falsely rejected destinations the
    // canonical projection accepts.
    it('paths with capability.movementMode so motive costs match the projection', () => {
      let waterGrid = createHexGrid({ radius: 3 });
      waterGrid = setHexTerrain(waterGrid, { q: 0, r: -1 }, TerrainType.Water);
      const hoverCap: IMovementCapability = {
        walkMP: 1,
        runMP: 2,
        jumpMP: 0,
        movementMode: 'hover',
      };
      const pos = { ...position, unitId: 'hover' };

      const result = validateMovement({
        grid: waterGrid,
        position: pos,
        destination: { q: 0, r: -1 },
        newFacing: Facing.North,
        movementType: MovementType.Walk,
        capability: hoverCap,
      });

      // Hover pays no water-depth surcharge: 1 MP, matching the projection.
      expect(result.valid).toBe(true);
      expect(result.mpCost).toBe(1);
      expect(result.heatGenerated).toBe(0);
    });
  });

  // =========================================================================
  // Valid Destinations
  // =========================================================================

  describe('getValidDestinations()', () => {
    it('should return destinations within walk range', () => {
      const capability = createMovementCapability(2, 0);

      const destinations = getValidDestinations(
        grid,
        position,
        MovementType.Walk,
        capability,
      );

      // Should include straight-ahead hexes at movement point costs 0, 1, and 2.
      expect(destinations.some((d) => d.q === 0 && d.r === 0)).toBe(true); // Stay
      expect(destinations.some((d) => d.q === 0 && d.r === -1)).toBe(true); // Cost 1
      expect(destinations.some((d) => d.q === 0 && d.r === -2)).toBe(true); // Cost 2
    });

    it('should return only current position for stationary', () => {
      const capability = createMovementCapability(4, 4);

      const destinations = getValidDestinations(
        grid,
        position,
        MovementType.Stationary,
        capability,
      );

      expect(destinations.length).toBe(1);
      expect(destinations[0]).toEqual({ q: 0, r: 0 });
    });
  });

  // =========================================================================
  // Terrain Movement Cost
  // =========================================================================

  describe('getHexMovementCost()', () => {
    it.each([
      ['clear', undefined, 'walk', 1],
      ['light woods', TerrainType.LightWoods, 'walk', 2],
      ['heavy woods', TerrainType.HeavyWoods, 'walk', 3],
      ['heavy woods', TerrainType.HeavyWoods, 'jump', 1],
      ['water', TerrainType.Water, 'walk', 2],
    ] as const)(
      'should cost %s terrain (%s) with %s at %i',
      (_label, terrain, mode, expected) => {
        let grid = createHexGrid({ radius: 3 });
        if (terrain) grid = setHexTerrain(grid, { q: 0, r: 0 }, terrain);
        expect(getHexMovementCost(grid, { q: 0, r: 0 }, mode)).toBe(expected);
      },
    );

    it.each([
      ['one level up', 0, 1, TerrainType.Clear, 2],
      ['two levels up', 0, 2, TerrainType.Clear, 3],
      ['more than two levels up', 0, 3, TerrainType.Clear, Infinity],
      ['two levels down', 2, 0, TerrainType.Clear, 3],
      ['one level up into light woods', 0, 1, TerrainType.LightWoods, 3],
    ])(
      'should cost a walk %s',
      (_label, startElevation, endElevation, terrain, expected) => {
        let grid = createHexGrid({ radius: 3 });
        grid = setHexTerrain(
          grid,
          { q: 0, r: 0 },
          TerrainType.Clear,
          startElevation,
        );
        grid = setHexTerrain(grid, { q: 1, r: 0 }, terrain, endElevation);
        const cost = getHexMovementCost(grid, { q: 1, r: 0 }, 'walk', {
          q: 0,
          r: 0,
        });
        expect(cost).toBe(expected);
      },
    );

    it('should return Infinity for invalid hex', () => {
      const grid = createHexGrid({ radius: 3 });
      const cost = getHexMovementCost(grid, { q: 100, r: 100 }, 'walk');
      expect(cost).toBe(Infinity);
    });
  });

  // =========================================================================
  // Attacker Movement Modifier
  // =========================================================================

  describe('calculateAttackerMovementModifier()', () => {
    it('should return correct modifiers', () => {
      expect(calculateAttackerMovementModifier(MovementType.Stationary)).toBe(
        0,
      );
      expect(calculateAttackerMovementModifier(MovementType.Walk)).toBe(1);
      expect(calculateAttackerMovementModifier(MovementType.Run)).toBe(2);
      expect(calculateAttackerMovementModifier(MovementType.Jump)).toBe(3);
    });
  });

  // =========================================================================
  // Pathfinding
  // =========================================================================

  describe('findPath()', () => {
    it.each([
      [3, 1, 2],
      [3, 0, 1],
      [5, 3, 4],
    ])(
      'on a radius %i grid finds a path to q=%i of %i hexes',
      (radius, q, length) => {
        const grid = createHexGrid({ radius });
        const path = findPath({
          grid,
          start: { q: 0, r: 0 },
          end: { q, r: 0 },
        });

        expect(path).toHaveLength(length);
      },
    );

    it('should return null for path outside grid', () => {
      const grid = createHexGrid({ radius: 2 });
      const path = findPath({
        grid,
        start: { q: 0, r: 0 },
        end: { q: 10, r: 0 },
      });

      expect(path).toBeNull();
    });
  });
});
