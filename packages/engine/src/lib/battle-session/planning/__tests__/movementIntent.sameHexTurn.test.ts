/**
 * Drafted same-hex turn ("Turn in place"). Picking a facing with no waypoint
 * drafts a locomotion item with no legs; it is priced like any other turn,
 * checked by the commit owner, and declared as a zero-hex ground move with the
 * chosen facing. Reselecting the start facing, popping, appending and posture
 * edits never leave a turn priced for a posture state that no longer holds.
 *
 * Engine evidence (`validateCommittedMovement`, path [start]): a standing Mek
 * pays 1 MP per hexside; a Stationary declaration is rejected; turning after
 * standing is free (MegaMek 48fcb2f64 `GetUpStep.java:63`, `TurnStep.java:78`).
 */

import { describe, expect, it } from '@jest/globals';

import type {
  ILocomotionLeg,
  IMovementCapability,
  IMovementIntentState,
  IUnitGameState,
} from '@/types/gameplay';

import {
  addPostureActionReducer,
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  intentToMovementDeclaration,
  popWaypointReducer,
  removeIntentItemReducer,
  selectBudgetOptions,
  selectLedgerTotalMp,
  selectRouteCheckedBudgetOptions,
  setFinalFacingReducer,
} from '@/lib/battle-session/planning/movementIntent';
import { createTacticalMapUnitState } from '@/testing/tactical-map.fixture-helpers';
import { Facing, GameSide, MovementType } from '@/types/gameplay';
import { createHexGrid } from '@/utils/gameplay/hexGrid';

const START = { q: 0, r: 0 };
const grid = createHexGrid({ radius: 4 });
const jumper: IMovementCapability = {
  walkMP: 4,
  runMP: 6,
  jumpMP: 4,
  movementMode: 'walk',
  movementHeatProfile: 'mek',
};

function makeUnit(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return createTacticalMapUnitState({
    id: 'u',
    side: GameSide.Player,
    position: START,
    facing: Facing.North,
    prone: false,
    hullDown: false,
    ...overrides,
  });
}

function turn(
  state: IMovementIntentState,
  facing: Facing,
  mpCost: number,
): IMovementIntentState {
  return setFinalFacingReducer(state, facing, mpCost, Facing.North);
}

const leg: ILocomotionLeg = {
  from: { hex: START, facingChange: 0 },
  to: { hex: { q: 0, r: -1 }, facingChange: 0 },
  path: [{ q: 0, r: -1 }],
  mpCost: 1,
};

describe('drafted same-hex turn reducers', () => {
  it('drafts a turn in place with no legs and its turning MP', () => {
    const drafted = turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.Southeast, 2);
    expect(drafted.items).toEqual([
      {
        kind: 'locomotion',
        legs: [],
        finalFacing: Facing.Southeast,
        finalFacingMpCost: 2,
      },
    ]);
    expect(selectLedgerTotalMp(drafted)).toBe(2);
  });

  it('needs the start facing to draft one, so existing callers stay a no-op', () => {
    expect(
      setFinalFacingReducer(INITIAL_MOVEMENT_INTENT_STATE, Facing.South, 3),
    ).toBe(INITIAL_MOVEMENT_INTENT_STATE);
  });

  it('reselecting the start facing restores the prior empty or posture-only state', () => {
    expect(
      turn(
        turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.South, 3),
        Facing.North,
        0,
      ),
    ).toEqual(INITIAL_MOVEMENT_INTENT_STATE);
    const posture = addPostureActionReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      'STAND_UP',
      2,
    );
    expect(turn(turn(posture, Facing.South, 0), Facing.North, 0).items).toEqual(
      posture.items,
    );
    expect(turn(posture, Facing.North, 0).items).toEqual(posture.items);
  });

  it('appending a waypoint replaces the drafted turn and drops its cost', () => {
    const appended = appendWaypointReducer(
      turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.South, 3),
      leg,
      Facing.North,
    );
    expect(appended.items).toEqual([
      { kind: 'locomotion', legs: [leg], finalFacing: Facing.North },
    ]);
    expect(selectLedgerTotalMp(appended)).toBe(1);
  });

  it('pop and removing the turn row clear it; posture edits drop it for repricing', () => {
    const posture = addPostureActionReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      'STAND_UP',
      2,
    );
    const drafted = turn(posture, Facing.South, 0);
    expect(popWaypointReducer(drafted, Facing.North).items).toEqual(
      posture.items,
    );
    expect(removeIntentItemReducer(drafted, 1).items).toEqual(posture.items);
    // Removing the stand-up would leave a turn priced free after standing.
    expect(removeIntentItemReducer(drafted, 0).items).toEqual([]);
    expect(
      addPostureActionReducer(
        turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.South, 3),
        'GO_PRONE',
        1,
      ).items,
    ).toEqual([{ kind: 'posture', action: 'GO_PRONE', mpCost: 1 }]);
  });
});

describe('drafted same-hex turn budgets and declaration', () => {
  it('offers only ground budgets carrying the turning MP', () => {
    const unit = makeUnit();
    const drafted = turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.Southeast, 2);
    const options = selectBudgetOptions(drafted, {
      capability: jumper,
      currentHeat: 0,
      unit,
    });
    expect(options.map((o) => [o.mode, o.ledgerMp])).toEqual([
      [MovementType.Walk, 2],
      [MovementType.Run, 2],
    ]);
  });

  it('charges the implicit stand of a prone unit whose turn is free after standing', () => {
    const unit = makeUnit({ prone: true });
    const drafted = turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.South, 0);
    const walk = selectBudgetOptions(drafted, {
      capability: jumper,
      currentHeat: 0,
      unit,
    }).find((o) => o.mode === MovementType.Walk);
    expect(walk?.ledgerMp).toBe(2);
  });

  it('declares path [start], zero translated hexes and the chosen facing under a ground mode only', () => {
    const drafted = turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.Southeast, 2);
    expect(
      intentToMovementDeclaration(
        drafted,
        MovementType.Walk,
        START,
        Facing.North,
      ),
    ).toEqual({
      destination: START,
      facing: Facing.Southeast,
      movementType: MovementType.Walk,
      path: [START],
    });
    for (const mode of [MovementType.Jump, MovementType.Stationary]) {
      expect(
        intentToMovementDeclaration(drafted, mode, START, Facing.North),
      ).toBeNull();
    }
  });

  it('checks the turn with the commit owner: accepted heat, rejected when immobile', () => {
    const unit = makeUnit();
    const checked = selectRouteCheckedBudgetOptions(
      turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.Southeast, 2),
      { capability: jumper, currentHeat: 0, unit },
      { grid },
    );
    expect(checked.map((o) => [o.mode, o.affordable, o.heatGenerated])).toEqual(
      [
        [MovementType.Walk, true, 1],
        [MovementType.Run, true, 2],
      ],
    );

    // A stale zero-cost turn on an immobile unit fits the ledger, but the
    // commit owner charges the turn against 0 MP and rejects it.
    const immobile = { ...jumper, walkMP: 0, runMP: 0, jumpMP: 0 };
    const stale = turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.Northeast, 0);
    const context = { capability: immobile, currentHeat: 0, unit };
    expect(
      selectBudgetOptions(stale, context).find(
        (o) => o.mode === MovementType.Walk,
      )?.affordable,
    ).toBe(true);
    expect(
      selectRouteCheckedBudgetOptions(stale, context, { grid }).some(
        (o) => o.affordable,
      ),
    ).toBe(false);
  });

  it('accepts a genuinely free turn for a unit whose turns are free', () => {
    const unit = makeUnit();
    const checked = selectRouteCheckedBudgetOptions(
      turn(INITIAL_MOVEMENT_INTENT_STATE, Facing.South, 0),
      {
        capability: { ...jumper, jumpMP: 0, turnsAreFree: true },
        currentHeat: 0,
        unit,
      },
      { grid },
    );
    expect(checked.find((o) => o.mode === MovementType.Walk)).toMatchObject({
      affordable: true,
      ledgerMp: 0,
    });
  });
});

describe('drafted turn while prone', () => {
  const unit = makeUnit({ prone: true, unitType: 'BattleMech' as never });
  const context = { capability: jumper, currentHeat: 0, unit };
  const prone = addPostureActionReducer(
    INITIAL_MOVEMENT_INTENT_STATE,
    'TURN_PRONE',
    0,
  );
  const turned = turn(prone, Facing.South, 3);

  it('replaces a drafted stand, and a stand or a destination replaces it', () => {
    const stand = addPostureActionReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      'STAND_UP',
      2,
    );
    expect(addPostureActionReducer(stand, 'TURN_PRONE', 0)).toEqual(prone);
    expect(addPostureActionReducer(turned, 'STAND_UP', 2)).toEqual(stand);
    expect(appendWaypointReducer(turned, leg, Facing.North).items).toEqual([
      { kind: 'locomotion', legs: [leg], finalFacing: Facing.North },
    ]);
  });

  it('charges the turn alone and declares it prone at a walk or a run', () => {
    const options = selectRouteCheckedBudgetOptions(turned, context, { grid });
    expect(
      options.map((o) => [o.mode, o.ledgerMp, o.affordable, o.heatGenerated]),
    ).toEqual([
      [MovementType.Walk, 3, true, 1],
      [MovementType.Run, 3, true, 2],
    ]);
    expect(
      intentToMovementDeclaration(
        turned,
        MovementType.Walk,
        START,
        Facing.North,
      ),
    ).toEqual({
      destination: START,
      facing: Facing.South,
      movementType: MovementType.Walk,
      path: [START],
      stayProne: true,
    });
  });
});

describe('going hull down after a turn', () => {
  it('costs the standing price, whatever posture the order was picked in', () => {
    // Picked while prone for 1 MP. The turn is paid from the feet, so is this.
    const picked = addPostureActionReducer(
      INITIAL_MOVEMENT_INTENT_STATE,
      'HULL_DOWN',
      1,
    );
    expect(selectLedgerTotalMp(picked)).toBe(1);

    const turned = turn(picked, Facing.Northeast, 1);
    expect(turned.items.map((item) => item.kind)).toEqual([
      'posture',
      'locomotion',
    ]);
    expect(selectLedgerTotalMp(turned)).toBe(3);
  });
});
