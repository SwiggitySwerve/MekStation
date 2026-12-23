/**
 * A Jump budget prices the composed route as a jump, not as the ground route
 * it was drawn with. Each leg costs its hex distance (`jumpLegMpCost`, the
 * price `routeLeg` gives a Jump leg) and the final-facing turn is free:
 *
 *  - MegaMek 48fcb2f64 `MoveStep.java:3293` (`mp = 1`) and
 *    `MoveStep.java:3382-3384` (jumping skips every terrain/elevation add):
 *    one MP per hex jumped.
 *  - MegaMek 48fcb2f64 `TurnStep.java:77-79`: a turn costs 0 MP while jumping.
 *
 * A route with a bend consumes more of the route allowance than the
 * engine charges for the landing. The player needs both figures.
 *
 * @spec openspec/specs/tactical-movement-intent/spec.md
 */

import { describe, expect, it } from '@jest/globals';

import type { IBudgetProjectionContext } from '@/stores/useGameplayStore.movementIntent';
import type {
  IHexCoordinate,
  ILocomotionLeg,
  IMovementCapability,
  IMovementIntentState,
  IUnitGameState,
} from '@/types/gameplay';

import {
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  selectBudgetOptions,
  selectRouteCheckedBudgetOptions,
  selectLedgerTotalMpForMode,
  setFinalFacingReducer,
} from '@/stores/useGameplayStore.movementIntent';
import { Facing, MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { calculateMovementHeat } from '@/utils/gameplay/movement/modifiers';

function groundLeg(
  from: IHexCoordinate,
  path: readonly IHexCoordinate[],
  mpCost: number,
): ILocomotionLeg {
  return {
    from: { hex: from, facingChange: 0 },
    to: { hex: path[path.length - 1], facingChange: 0 },
    path,
    mpCost,
  };
}

function budgets(
  state: IMovementIntentState,
  capability: IMovementCapability,
): Record<string, { ledgerMp: number; affordable: boolean; heat: number }> {
  const context: IBudgetProjectionContext = {
    capability,
    currentHeat: 0,
    movementHeatProfile: 'mek',
  };
  return Object.fromEntries(
    selectBudgetOptions(state, context).map((option) => [
      option.mode,
      {
        ledgerMp: option.ledgerMp,
        affordable: option.affordable,
        heat: option.heatGenerated,
      },
    ]),
  );
}

/** WVR-6R: Walk 5 / Run 8 / Jump 5. */
const wolverine: IMovementCapability = {
  walkMP: 5,
  runMP: 8,
  jumpMP: 5,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

describe('Jump ledger prices legs by hex distance', () => {
  it('prices the ground route from -3,-2 to -2,-4 plus the final turn separately from Jump', () => {
    const routed = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      groundLeg(
        { q: -3, r: -2 },
        [
          { q: -2, r: -3 },
          { q: -2, r: -4 },
        ],
        4,
      ),
      Facing.North,
    );
    const facedNe = setFinalFacingReducer(routed, Facing.Northeast, 1);

    expect(selectLedgerTotalMpForMode(facedNe, MovementType.Walk)).toBe(5);
    expect(selectLedgerTotalMpForMode(facedNe, MovementType.Run)).toBe(5);
    expect(selectLedgerTotalMpForMode(facedNe, MovementType.Jump)).toBe(2);

    const options = budgets(facedNe, wolverine);
    expect(options[MovementType.Walk].ledgerMp).toBe(5);
    expect(options[MovementType.Run].ledgerMp).toBe(5);
    expect(options[MovementType.Jump]).toEqual({
      ledgerMp: 2,
      affordable: true,
      heat: calculateMovementHeat(MovementType.Jump, 2, {
        movementHeatProfile: 'mek',
      }),
    });
  });

  it('a 6 MP overland leg two hexes away stays affordable to Jump 3', () => {
    const capability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 3,
      movementMode: 'walk',
      movementHeatProfile: 'mek',
    };
    const state = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      groundLeg(
        { q: 0, r: 0 },
        [
          { q: 0, r: -1 },
          { q: 0, r: -2 },
        ],
        6,
      ),
      Facing.North,
    );

    const options = budgets(state, capability);
    expect(options[MovementType.Walk]).toMatchObject({
      ledgerMp: 6,
      affordable: false,
    });
    expect(options[MovementType.Run]).toMatchObject({
      ledgerMp: 6,
      affordable: true,
    });
    expect(options[MovementType.Jump]).toMatchObject({
      ledgerMp: 2,
      affordable: true,
    });
  });

  it('jump heat counts hexes jumped, not the ground detour drawn', () => {
    // Ground detour of 5 hexes to a hex 4 away.
    const detour: readonly IHexCoordinate[] = [
      { q: 1, r: -1 },
      { q: 1, r: -2 },
      { q: 1, r: -3 },
      { q: 1, r: -4 },
      { q: 0, r: -4 },
    ];
    const state = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      groundLeg({ q: 0, r: 0 }, detour, 5),
      Facing.North,
    );

    const jump = budgets(state, wolverine)[MovementType.Jump];
    expect(jump.ledgerMp).toBe(4);
    expect(jump.heat).toBe(
      calculateMovementHeat(MovementType.Jump, 4, {
        movementHeatProfile: 'mek',
      }),
    );
    expect(jump.heat).toBe(4);
  });

  it('budgets both legs of a dogleg and reports the separate landing charge', () => {
    const first = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      groundLeg(
        { q: 0, r: 0 },
        [
          { q: 0, r: -1 },
          { q: 0, r: -2 },
        ],
        2,
      ),
      Facing.North,
    );
    const dogleg = appendWaypointReducer(
      first,
      groundLeg(
        { q: 0, r: -2 },
        [
          { q: 1, r: -2 },
          { q: 2, r: -2 },
        ],
        4,
      ),
      Facing.Southeast,
    );

    expect(selectLedgerTotalMpForMode(dogleg, MovementType.Walk)).toBe(6);
    expect(selectLedgerTotalMpForMode(dogleg, MovementType.Jump)).toBe(4);
    const unit = {
      id: 'wvr',
      position: { q: 0, r: 0 },
      facing: Facing.North,
      heat: 0,
      prone: false,
      hullDown: false,
      movementThisTurn: MovementType.Stationary,
      destroyedLocations: [],
      destroyedEquipment: [],
    } as unknown as IUnitGameState;
    const context = {
      unit,
      unitId: unit.id,
      capability: wolverine,
      currentHeat: 0,
      movementHeatProfile: 'mek' as const,
    };
    const routeCheck = { grid: createHexGrid({ radius: 5 }) };
    const budgetFor = (intent: IMovementIntentState) =>
      selectRouteCheckedBudgetOptions(intent, context, routeCheck).find(
        (option) => option.mode === MovementType.Jump,
      );
    expect(budgetFor(dogleg)).toMatchObject({
      ledgerMp: 4,
      affordable: true,
      jumpLandingMp: 2,
      heatGenerated: 3,
    });
    expect(budgetFor(first)).not.toHaveProperty('jumpLandingMp');
    // A shorter landing distance must not reopen an exhausted route.
    const over = appendWaypointReducer(
      dogleg,
      groundLeg(
        { q: 2, r: -2 },
        [
          { q: 2, r: -1 },
          { q: 2, r: 0 },
        ],
        3,
      ),
      Facing.South,
    );
    expect(budgetFor(over)).toMatchObject({ ledgerMp: 6, affordable: false });
    expect(budgetFor(over)).not.toHaveProperty('jumpLandingMp');
  });

  it('keeps posture MP and drops a same-hex turn under Jump', () => {
    const withPosture: IMovementIntentState = {
      items: [
        { kind: 'posture', action: 'STAND_UP', mpCost: 2 },
        {
          kind: 'locomotion',
          legs: [
            groundLeg(
              { q: 0, r: 0 },
              [
                { q: 0, r: -1 },
                { q: 0, r: -2 },
              ],
              5,
            ),
          ],
          finalFacing: Facing.Northeast,
          finalFacingMpCost: 1,
        },
      ],
      lockedMode: null,
    };
    expect(selectLedgerTotalMpForMode(withPosture, MovementType.Walk)).toBe(8);
    expect(selectLedgerTotalMpForMode(withPosture, MovementType.Jump)).toBe(4);

    const sameHexTurn = setFinalFacingReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      Facing.South,
      3,
      Facing.North,
    );
    expect(selectLedgerTotalMpForMode(sameHexTurn, MovementType.Walk)).toBe(3);
    expect(selectLedgerTotalMpForMode(sameHexTurn, MovementType.Jump)).toBe(0);
  });
});

describe('Jump heat with a partial wing', () => {
  // MegaMek 48fcb2f64 Mek.java:2041-2046: the wing's MP generate no heat.
  it('leaves the wing bonus out of the heat, as the commit does', () => {
    const hexes = Array.from({ length: 6 }, (_, i) => ({ q: 0, r: -i - 1 }));
    const composed = appendWaypointReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      groundLeg({ q: 0, r: 0 }, hexes, 6),
      Facing.North,
    );
    const options = budgets(composed, {
      ...wolverine,
      jumpMP: 7,
      partialWingJumpBonus: 2,
    });
    expect(options[MovementType.Jump].heat).toBe(4);
  });
});
