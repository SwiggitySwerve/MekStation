/**
 * Movement pricing at its owners. Each expectation is the hand-worked rule
 * value; never change one to match the current result.
 *
 * Pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (`goalPins.megamek`, config/reference-policy/derivation.json), paths under
 * megamek/src/megamek/common/:
 * - TMM brackets 0-2 +0, 3-4 +1, 5-6 +2, 7-9 +3, 10-17 +4, 18-24 +5, 25+ +6,
 *   jumped +1: `compute/Compute.java:3099-3146`.
 * - Each facing change costs 1 MP: `moves/TurnStep.java:77-79`.
 * - 1 MP per hex (`moves/MoveStep.java:3293`) plus 1 MP per level of
 *   elevation change for a Mek (`moves/MoveStep.java:3575`).
 */
import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  MovementType,
  createHexGrid,
  deriveMovementRangeHexForDestination,
  makeUnitAtOrigin,
  setHex,
  validateCommittedMovement,
  validateMovement,
  type IHexCoordinate,
  type IHexGrid,
  N,
  STRAIGHT_NORTH_4,
  hillGrid,
} from './reachable.test-helpers';

const MEK_5_8 = { walkMP: 5, runMP: 8, jumpMP: 0 };

describe('a move submitted without a path omits the final turn', () => {
  it('4 hexes then North -> Northwest costs 5 MP with or without a path', () => {
    const input = {
      grid: createHexGrid({ radius: 8 }),
      unit: makeUnitAtOrigin(),
      to: N(4),
      facing: Facing.Northwest,
      movementType: MovementType.Run,
      capability: MEK_5_8,
    };

    expect(
      validateCommittedMovement({ ...input, path: STRAIGHT_NORTH_4 }),
    ).toMatchObject({ valid: true, mpCost: 5 });
    expect(validateCommittedMovement(input)).toMatchObject({
      valid: true,
      mpCost: 5,
    });
  });

  it('a 5 MP final-turn move is refused at Walk 4 without a path, as with one', () => {
    const input = {
      grid: createHexGrid({ radius: 8 }),
      unit: makeUnitAtOrigin(),
      to: N(4),
      facing: Facing.Northwest,
      movementType: MovementType.Walk,
      capability: { walkMP: 4, runMP: 6, jumpMP: 0 },
    };

    expect(
      validateCommittedMovement({ ...input, path: STRAIGHT_NORTH_4 }),
    ).toMatchObject({ valid: false, reason: 'InsufficientMP' });
    expect(validateCommittedMovement(input)).toMatchObject({
      valid: false,
      reason: 'InsufficientMP',
    });
  });
});

describe('up one level and down again is priced above 6 MP', () => {
  it('projection finds the 6 MP straight path', () => {
    const projection = deriveMovementRangeHexForDestination(
      makeUnitAtOrigin(),
      MovementType.Run,
      hillGrid(),
      MEK_5_8,
      N(4),
    );

    expect(projection).toMatchObject({
      reachable: true,
      mpCost: 6,
      path: STRAIGHT_NORTH_4,
    });
  });

  it('a 6-walk Mek may walk the 6 MP explicit path', () => {
    expect(
      validateCommittedMovement({
        grid: hillGrid(),
        unit: makeUnitAtOrigin(),
        to: N(4),
        facing: Facing.North,
        movementType: MovementType.Walk,
        capability: { walkMP: 6, runMP: 9, jumpMP: 0 },
        path: STRAIGHT_NORTH_4,
      }),
    ).toMatchObject({ valid: true, mpCost: 6 });
  });

  it('validateMovement, used by both AI paths, accepts it at 6 MP', () => {
    expect(
      validateMovement({
        grid: hillGrid(),
        position: {
          unitId: 'u1',
          coord: N(0),
          facing: Facing.North,
          prone: false,
          isStuck: false,
        },
        destination: N(4),
        newFacing: Facing.North,
        movementType: MovementType.Run,
        capability: MEK_5_8,
        currentHeat: 0,
      }),
    ).toMatchObject({ valid: true, mpCost: 6 });
  });
});
