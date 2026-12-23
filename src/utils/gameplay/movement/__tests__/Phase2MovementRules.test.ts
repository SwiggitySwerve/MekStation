/**
 * Phase 2.1 independent movement examples at the rule owners: target
 * movement modifier brackets, mobility budgets, MP spent along an explicit
 * path and hexes entered.
 *
 * No published edition/page was verified in this checkout, so every rule is
 * cited from pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * (`goalPins.megamek`, config/reference-policy/derivation.json), paths under
 * megamek/src/megamek/common/:
 * - TMM brackets: `compute/Compute.java:3099-3146`. 0 hexes and not jumped
 *   gives no modifier (:3102-3104); 3-4 +1, 5-6 +2, 7-9 +3, 10-17 +4,
 *   18-24 +5, 25+ +6 (:3124-3135); jumped adds +1 (:3141-3145). The value is
 *   read from `entity.delta_distance` (:3056-3060).
 * - Run MP = ceil(1.5 x walk MP): `units/Entity.java:4015-4016`.
 * - 1 MP to enter a hex: `moves/MoveStep.java:3293`.
 * - Depth-1 water costs a standing Mek +1 MP: `moves/MoveStep.java:3457-3458`.
 * - Running into water of depth 1+ is prohibited: `moves/MoveStep.java:766-775`.
 * - Each level of elevation change costs a Mek +1 MP: `moves/MoveStep.java:3575`.
 * - Each facing change costs 1 MP (0 while jumping): `moves/TurnStep.java:77-79`.
 * - Distance grows by 1 per hex entered, never for a turn:
 *   `moves/MoveStep.java:580`.
 */
import { describe, expect, it } from '@jest/globals';

import { calculateRunMP } from '@/utils/construction/movementCalculations';
import { calculateTMM } from '@/utils/gameplay/toHit/movementModifiers';

import { hexesEnteredAlongPath } from '../eventPath';
import {
  Facing,
  MovementType,
  TerrainType,
  createHexGrid,
  makeUnitAtOrigin,
  setHex,
  terrainStringFromFeatures,
  validateCommittedMovement,
  type IHexCoordinate,
  type IHexGrid,
  type IMovementCapability,
} from './reachable.test-helpers';

const N = (n: number): IHexCoordinate => ({ q: 0, r: n === 0 ? 0 : -n });
const STRAIGHT_NORTH_4: readonly IHexCoordinate[] = [
  N(0),
  N(1),
  N(2),
  N(3),
  N(4),
];
const WATER_1 = terrainStringFromFeatures([
  { type: TerrainType.Water, level: 1 },
]);
/** A 5/8 Mek: run MP is derived, not typed, so the budget follows the rule. */
const MEK_5_8: IMovementCapability = {
  walkMP: 5,
  runMP: calculateRunMP(5),
  jumpMP: 0,
};

function clearGrid(): IHexGrid {
  return createHexGrid({ radius: 8 });
}

function commit(input: {
  readonly grid: IHexGrid;
  readonly path: readonly IHexCoordinate[];
  readonly facing: Facing;
  readonly movementType: MovementType;
  readonly capability?: IMovementCapability;
}) {
  return validateCommittedMovement({
    grid: input.grid,
    unit: makeUnitAtOrigin(),
    to: input.path[input.path.length - 1],
    facing: input.facing,
    movementType: input.movementType,
    capability: input.capability ?? MEK_5_8,
    path: input.path,
  });
}

describe('TMM brackets (Compute.java:3099-3146)', () => {
  // [hexes entered, TMM not jumping]
  const BRACKETS: readonly (readonly [number, number])[] = [
    [0, 0],
    [1, 0],
    [2, 0],
    [3, 1],
    [4, 1],
    [5, 2],
    [6, 2],
    [7, 3],
    [9, 3],
    [10, 4],
    [17, 4],
    [18, 5],
    [24, 5],
    [25, 6],
    [40, 6],
  ];

  it.each(BRACKETS)('walked or ran %i hexes: +%i', (hexes, tmm) => {
    expect(calculateTMM(MovementType.Walk, hexes).value).toBe(tmm);
    expect(calculateTMM(MovementType.Run, hexes).value).toBe(tmm);
  });

  it.each(BRACKETS.filter(([hexes]) => hexes > 0))(
    'jumped %i hexes: bracket +%i, plus 1 for jumping',
    (hexes, tmm) => {
      expect(calculateTMM(MovementType.Jump, hexes).value).toBe(tmm + 1);
    },
  );

  it('a stationary unit has no modifier', () => {
    expect(calculateTMM(MovementType.Stationary, 0).value).toBe(0);
  });
});

describe('mobility budget (Entity.java:4015-4016, TurnStep.java:77-79)', () => {
  it('derives run MP as ceil(1.5 x walk): 3 -> 5, 4 -> 6, 5 -> 8, 8 -> 12', () => {
    expect([3, 4, 5, 8].map((walk) => calculateRunMP(walk))).toEqual([
      5, 6, 8, 12,
    ]);
  });

  it('4 hexes then 3 facing changes cost 7 MP: refused walking at 5, accepted running at 8', () => {
    const input = {
      grid: clearGrid(),
      path: STRAIGHT_NORTH_4,
      facing: Facing.South,
    };

    expect(commit({ ...input, movementType: MovementType.Walk })).toMatchObject(
      { valid: false, reason: 'InsufficientMP', mpCost: 7 },
    );
    expect(commit({ ...input, movementType: MovementType.Run })).toMatchObject({
      valid: true,
      mpCost: 7,
    });
  });
});

describe('explicit path: different MP for the same 4 hexes (Lock In)', () => {
  it('clear control: 4 hexes, no turn, 4 MP', () => {
    expect(
      commit({
        grid: clearGrid(),
        path: STRAIGHT_NORTH_4,
        facing: Facing.North,
        movementType: MovementType.Run,
      }),
    ).toMatchObject({ valid: true, mpCost: 4, path: STRAIGHT_NORTH_4 });
  });

  it('a final turn North -> Northwest adds 1 MP: 5 MP', () => {
    expect(
      commit({
        grid: clearGrid(),
        path: STRAIGHT_NORTH_4,
        facing: Facing.Northwest,
        movementType: MovementType.Run,
      }),
    ).toMatchObject({ valid: true, mpCost: 5 });
  });

  it('walking through one depth-1 water hex: 1 + 2 + 1 + 1 = 5 MP', () => {
    expect(
      commit({
        grid: setHex(clearGrid(), N(2), WATER_1),
        path: STRAIGHT_NORTH_4,
        facing: Facing.North,
        movementType: MovementType.Walk,
      }),
    ).toMatchObject({ valid: true, mpCost: 5 });
  });

  it('refuses running into depth-1 water even with MP to spare', () => {
    expect(
      commit({
        grid: setHex(clearGrid(), N(2), WATER_1),
        path: STRAIGHT_NORTH_4,
        facing: Facing.North,
        movementType: MovementType.Run,
      }),
    ).toMatchObject({ valid: false, reason: 'TerrainBlocked' });
  });

  it('one level up and one down: 1 + 2 + 1 + 2 = 6 MP', () => {
    // Walking the same path at exactly 6 MP is refused today; see
    // Phase2MovementOwnerGaps.test.ts.
    const grid = setHex(setHex(clearGrid(), N(2), '', 1), N(3), '', 1);

    expect(
      commit({
        grid,
        path: STRAIGHT_NORTH_4,
        facing: Facing.North,
        movementType: MovementType.Run,
      }),
    ).toMatchObject({ valid: true, mpCost: 6 });
  });

  it('three levels climbed one at a time: 1 + 2 + 1 + 1 = 5 MP', () => {
    const grid = setHex(
      setHex(setHex(clearGrid(), N(2), '', 1), N(3), '', 1),
      N(4),
      '',
      1,
    );

    expect(
      commit({
        grid,
        path: STRAIGHT_NORTH_4,
        facing: Facing.North,
        movementType: MovementType.Walk,
      }),
    ).toMatchObject({ valid: true, mpCost: 5 });
  });

  it('turning in place North -> South: 3 MP', () => {
    expect(
      commit({
        grid: clearGrid(),
        path: [N(0)],
        facing: Facing.South,
        movementType: MovementType.Walk,
      }),
    ).toMatchObject({ valid: true, mpCost: 3 });
  });
});

describe('distance is hexes entered, not MP (MoveStep.java:580)', () => {
  it('counts 4 for each 4-hex path whatever it costs, and 0 for a turn in place', () => {
    expect(hexesEnteredAlongPath(STRAIGHT_NORTH_4)).toBe(4);
    expect(hexesEnteredAlongPath([N(0)])).toBe(0);
  });

  it('4 hexes give +1 whether they cost 4, 5 or 6 MP; their MP would give +1, +2, +2', () => {
    const distance = hexesEnteredAlongPath(STRAIGHT_NORTH_4);

    expect(calculateTMM(MovementType.Run, distance).value).toBe(1);
    // Discriminates the defect: MP as distance crosses into the 5-6 bracket.
    expect(
      [4, 5, 6].map((mp) => calculateTMM(MovementType.Run, mp).value),
    ).toEqual([1, 2, 2]);
  });
});
