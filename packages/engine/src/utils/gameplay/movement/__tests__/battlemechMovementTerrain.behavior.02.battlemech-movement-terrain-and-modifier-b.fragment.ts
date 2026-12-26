import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  MovementType,
  TerrainType,
  assertMovementStepConservation,
  calculateSingleForwardLateralShiftCost,
  createHexGrid,
  decomposeMovementSteps,
  maneuveringAceLateralShiftDirection,
  positionAtOrigin,
  setHex,
  validateMovement,
} from './battlemechMovementTerrain.test-helpers';

describe('BattleMech movement, terrain, and modifier behavior', () => {
  it('applies source-backed Maneuvering Ace biped lateral-shift MP while preserving facing', () => {
    const grid = createHexGrid({ radius: 3 });
    const lateralRight = { q: 1, r: -1 };
    const maneuveringAce = { pilotAbilities: ['maneuvering_ace'] };

    const withoutAbility = validateMovement({
      grid,
      position: positionAtOrigin(),
      destination: lateralRight,
      newFacing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
    });
    const withAbility = validateMovement({
      grid,
      position: positionAtOrigin(),
      destination: lateralRight,
      newFacing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      currentHeat: 0,
      movementContext: maneuveringAce,
    });
    const decomposition = decomposeMovementSteps({
      from: { q: 0, r: 0 },
      to: lateralRight,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 2,
      path: [{ q: 0, r: 0 }, lateralRight],
      grid,
      movementContext: maneuveringAce,
    });

    expect(
      maneuveringAceLateralShiftDirection({
        from: { q: 0, r: 0 },
        to: lateralRight,
        facing: Facing.North,
      }),
    ).toBe('right');
    expect(
      calculateSingleForwardLateralShiftCost(
        {
          grid,
          from: { q: 0, r: 0 },
          to: lateralRight,
          movementType: 'walk',
        },
        1,
      ),
    ).toBe(2);
    expect(withoutAbility.valid).toBe(false);
    expect(withoutAbility.error).toContain('costs 3 MP');
    expect(withAbility).toMatchObject({
      valid: true,
      mpCost: 2,
      heatGenerated: 1,
    });
    expect(decomposition).toMatchObject({
      hexesMoved: 1,
      straightHexes: 1,
      turningMpCost: 0,
      netDisplacement: 1,
    });
    expect(decomposition.steps).toEqual([
      expect.objectContaining({
        kind: 'lateral',
        direction: 'right',
        from: { q: 0, r: 0 },
        to: lateralRight,
        mpCost: 2,
      }),
    ]);
    expect(() =>
      assertMovementStepConservation(decomposition, 2),
    ).not.toThrow();
  });

  it('validates QuadMek Maneuvering Ace lateral steps at entry cost while biped shifts keep the surcharge', () => {
    let grid = createHexGrid({ radius: 3 });
    const lateralRight = { q: 1, r: -1 };
    const maneuveringAce = { pilotAbilities: ['maneuvering_ace'] };

    grid = setHex(grid, lateralRight, { terrain: TerrainType.LightWoods });

    expect(
      calculateSingleForwardLateralShiftCost(
        {
          grid,
          from: { q: 0, r: 0 },
          to: lateralRight,
          movementType: 'walk',
          movementContext: maneuveringAce,
        },
        1,
      ),
    ).toBe(3);
    expect(
      calculateSingleForwardLateralShiftCost(
        {
          grid,
          from: { q: 0, r: 0 },
          to: lateralRight,
          movementType: 'walk',
          movementContext: maneuveringAce,
        },
        0,
      ),
    ).toBe(2);

    const bipedValidation = validateMovement({
      grid,
      position: positionAtOrigin(),
      destination: lateralRight,
      newFacing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
      currentHeat: 0,
      movementContext: maneuveringAce,
    });
    expect(bipedValidation).toMatchObject({
      valid: false,
      mpCost: 3,
    });
    expect(bipedValidation.error).toContain('costs 3 MP');

    const quadValidation = validateMovement({
      grid,
      position: positionAtOrigin(),
      destination: lateralRight,
      newFacing: Facing.North,
      movementType: MovementType.Walk,
      capability: { walkMP: 2, runMP: 3, jumpMP: 0, mekLegProfile: 'quad' },
      currentHeat: 0,
      movementContext: maneuveringAce,
    });
    const quadDecomposition = decomposeMovementSteps({
      from: { q: 0, r: 0 },
      to: lateralRight,
      fromFacing: Facing.North,
      toFacing: Facing.North,
      movementType: MovementType.Walk,
      mpUsed: 2,
      path: [{ q: 0, r: 0 }, lateralRight],
      grid,
      movementCapability: {
        walkMP: 2,
        runMP: 3,
        jumpMP: 0,
        mekLegProfile: 'quad',
      },
      movementContext: maneuveringAce,
    });
    expect(quadValidation).toMatchObject({
      valid: true,
      mpCost: 2,
      heatGenerated: 1,
    });
    expect(quadDecomposition.steps).toEqual([
      expect.objectContaining({
        kind: 'lateral',
        direction: 'right',
        from: { q: 0, r: 0 },
        to: lateralRight,
        mpCost: 2,
      }),
    ]);
    expect(() =>
      assertMovementStepConservation(quadDecomposition, 2),
    ).not.toThrow();

    grid = setHex(grid, lateralRight, { terrain: TerrainType.HeavyWoods });
    expect(
      calculateSingleForwardLateralShiftCost(
        {
          grid,
          from: { q: 0, r: 0 },
          to: lateralRight,
          movementType: 'walk',
          movementContext: maneuveringAce,
        },
        0,
      ),
    ).toBe(3);

    grid = setHex(grid, lateralRight, { elevation: 3 });
    expect(
      calculateSingleForwardLateralShiftCost(
        {
          grid,
          from: { q: 0, r: 0 },
          to: lateralRight,
          movementType: 'walk',
          movementContext: maneuveringAce,
        },
        0,
      ),
    ).toBe(Infinity);

    grid = setHex(grid, lateralRight, {
      terrain: TerrainType.Clear,
      elevation: 0,
      occupantId: 'enemy-1',
    });
    expect(
      calculateSingleForwardLateralShiftCost(
        {
          grid,
          from: { q: 0, r: 0 },
          to: lateralRight,
          movementType: 'walk',
          movementContext: maneuveringAce,
        },
        0,
      ),
    ).toBe(1);
    expect(
      validateMovement({
        grid,
        position: positionAtOrigin(),
        destination: lateralRight,
        newFacing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 2, runMP: 3, jumpMP: 0 },
        currentHeat: 0,
        movementContext: maneuveringAce,
      }),
    ).toMatchObject({
      valid: false,
      error: 'Destination hex is occupied',
      mpCost: 0,
    });
  });
});
