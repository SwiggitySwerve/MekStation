/**
 * Switching Forward/Backward in the middle of a draft keeps the legs already
 * placed, and Lock In gets them as one mixed move.
 */
import {
  Facing,
  type ILocomotionLeg,
  type IMovementIntentState,
  MovementType,
} from '@/types/gameplay';

import {
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  intentToMovementDeclaration,
  setBackwardReducer,
  setFinalFacingReducer,
} from '../movementIntent';

const START = { q: 0, r: 0 };
const BEHIND = { q: 0, r: 1 };
const NEXT = { q: 1, r: 0 };

const leg = (from: typeof START, to: typeof START): ILocomotionLeg => ({
  from: { hex: from, facingChange: 0 },
  to: { hex: to, facingChange: 0 },
  path: [to],
  mpCost: 1,
});

/** Back one hex (held facing the way of travel), then switch to forwards. */
function backThenForward(): IMovementIntentState {
  const backing = appendWaypointReducer(
    setBackwardReducer(INITIAL_MOVEMENT_INTENT_STATE, true),
    leg(START, BEHIND),
    Facing.South,
  );
  return setBackwardReducer(backing, false);
}

const declare = (state: IMovementIntentState) =>
  intentToMovementDeclaration(state, MovementType.Walk, START, Facing.North);

describe('a draft that mixes backward and forward legs', () => {
  it('keeps the backward leg and the facing when the direction changes', () => {
    expect(declare(backThenForward())).toEqual({
      destination: BEHIND,
      facing: Facing.North,
      movementType: MovementType.Walk,
      path: [START, BEHIND],
      backward: true,
    });
  });

  it('names the backward entries once a forward leg follows', () => {
    const state = appendWaypointReducer(
      backThenForward(),
      leg(BEHIND, NEXT),
      Facing.Northeast,
    );
    expect(declare(state)).toEqual({
      destination: NEXT,
      facing: Facing.Northeast,
      movementType: MovementType.Walk,
      path: [START, BEHIND, NEXT],
      backwardHexes: [1],
    });
  });

  it('keeps the picked facing when the unit switches back again', () => {
    const forward = setFinalFacingReducer(
      appendWaypointReducer(
        backThenForward(),
        leg(BEHIND, NEXT),
        Facing.Northeast,
      ),
      Facing.Southeast,
      1,
    );
    expect(declare(setBackwardReducer(forward, true))?.facing).toBe(
      Facing.Southeast,
    );
  });
});
