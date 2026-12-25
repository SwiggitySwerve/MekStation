/**
 * Phase 2.1 movement gaps at their owners. Each expectation is the
 * hand-worked rule value; at d5b4184e8 plus the uncommitted Phase 1 tree
 * every case here fails. Keep them failing until the owner is corrected;
 * never change an expectation to match the current result.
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

import { calculateTMM as calculateToHitTMM } from '@/utils/gameplay/toHit/movementModifiers';

import { calculateTMM as calculateMovementModuleTMM } from '../modifiers';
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
} from './reachable.test-helpers';

const N = (n: number): IHexCoordinate => ({ q: 0, r: n === 0 ? 0 : -n });
const STRAIGHT_NORTH_4: readonly IHexCoordinate[] = [
  N(0),
  N(1),
  N(2),
  N(3),
  N(4),
];
const MEK_5_8 = { walkMP: 5, runMP: 8, jumpMP: 0 };

/** Level 1 at N2 and N3, level 0 elsewhere: straight to N4 is 1+2+1+2 = 6 MP. */
function hillGrid(): IHexGrid {
  return setHex(setHex(createHexGrid({ radius: 8 }), N(2), '', 1), N(3), '', 1);
}

describe('GAP movement/modifiers.ts calculateTMM is a second TMM owner with other brackets', () => {
  // Owner: packages/engine/src/utils/gameplay/movement/modifiers.ts:129-143 uses
  // max(1, ceil(hexes / 5)); the to-hit owner
  // (packages/engine/src/utils/gameplay/toHit/movementModifiers.ts:18-46) uses the table.
  const CASES: readonly (readonly [MovementType, number, number])[] = [
    [MovementType.Walk, 1, 0],
    [MovementType.Walk, 2, 0],
    [MovementType.Run, 5, 2],
    [MovementType.Run, 7, 3],
    [MovementType.Run, 10, 4],
    [MovementType.Jump, 2, 1],
  ];

  it.each(CASES)(
    '%s %i hexes: +%i, equal to the to-hit owner',
    (type, hexes, tmm) => {
      expect(calculateToHitTMM(type, hexes).value).toBe(tmm);
      expect(calculateMovementModuleTMM(type, hexes)).toBe(tmm);
    },
  );
});

describe('GAP a move submitted without a path omits the final turn', () => {
  // Owner: packages/engine/src/utils/gameplay/movement/commitValidation.ts:207-208 takes the
  // projection's MP to the destination hex, which excludes the turn to the
  // declared final facing; only a supplied path replaces it (:228-231).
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

describe('GAP up one level and down again is priced above 6 MP', () => {
  it('projection finds the 6 MP straight path (reachableDestination.ts:86)', () => {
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

  it('a 6-walk Mek may walk the 6 MP explicit path (commitValidation.ts:118-131 refuses first)', () => {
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

  it('validateMovement, used by both AI paths, accepts it at 6 MP (validation.ts:77-102)', () => {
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
