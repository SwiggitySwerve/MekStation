/**
 * A composed multi-leg walk that leaves a shared start and comes back to it is
 * a new arrival. With a same-elevation friendly Mek still on the origin, the
 * Lock-In is refused at the real commit boundary (store -> engine
 * `canDeclareGroundRoute`), and the draft stays for amendment. The same loop
 * from an unshared origin is accepted, so a route is never refused only for
 * ending where it began.
 *
 * MegaMek 48fcb2f64 `Compute.java:567-727` (stacking); alternating battles use
 * the stricter one-unit-per-ground-position house rule.
 *
 * @spec openspec/changes/show-movement-consequences/specs/movement-system/spec.md
 */
import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededRandom } from '@/simulation/core';
import { useAnimationQueue } from '@/stores/useAnimationQueue';
import { useGameplayStore } from '@/stores/useGameplayStore';
import { InteractivePhase } from '@/stores/useGameplayStore.helpers';
import {
  appendWaypointReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  lockInReducer,
} from '@/stores/useGameplayStore.movementIntent';
import {
  Facing,
  GameEventType,
  MovementType,
  type IGameSession,
  type IHexCoordinate,
  type IMovementIntentState,
} from '@/types/gameplay';
import { coordToKey, hexNeighbor } from '@/utils/gameplay/hexMath';
import {
  CAPABILITY,
  FRIEND,
  MOVER,
  returnToOriginSession,
} from '@/utils/gameplay/movement/__tests__/returnToOriginFixture';

/** Three composed legs around a triangle: North, Southeast, Southwest. */
function loopHome(origin: IHexCoordinate): IMovementIntentState {
  const a = hexNeighbor(origin, Facing.North);
  const b = hexNeighbor(a, Facing.Southeast);
  expect(hexNeighbor(b, Facing.Southwest)).toEqual(origin);
  const legs: Array<[IHexCoordinate, IHexCoordinate, Facing, number]> = [
    [origin, a, Facing.North, 1],
    [a, b, Facing.Southeast, 3],
    [b, origin, Facing.Southwest, 3],
  ];
  const drafted = legs.reduce(
    (state, [from, to, facing, mpCost]) =>
      appendWaypointReducer(
        state,
        {
          from: { hex: from, facingChange: 0 },
          to: { hex: to, facingChange: 0 },
          path: [to],
          mpCost,
        },
        facing,
      ),
    INITIAL_MOVEMENT_INTENT_STATE,
  );
  return lockInReducer(drafted, MovementType.Walk);
}

function commitLoop(session: IGameSession) {
  const origin = session.currentState.units[MOVER].position;
  const interactiveSession = InteractiveSession.fromHydratedSession(session, {
    random: new SeededRandom(19),
    d6Roller: () => 4,
    playerUnits: [
      { ...session.currentState.units[MOVER], weapons: [], ...CAPABILITY },
    ],
  });
  const intent = loopHome(origin);
  const route = intent.items[0];
  if (route.kind !== 'locomotion') throw new Error('Expected a walking route');
  expect(route.legs).toHaveLength(3);
  for (const {
    to: { hex },
  } of route.legs.slice(0, -1)) {
    expect(interactiveSession.getGrid().hexes.has(coordToKey(hex))).toBe(true);
    expect(
      Object.values(session.currentState.units).some(
        (unit) => coordToKey(unit.position) === coordToKey(hex),
      ),
    ).toBe(false);
  }
  const before = session.events.length;
  useGameplayStore.setState({
    session,
    interactiveSession,
    interactivePhase: InteractivePhase.SelectMovement,
    ui: { ...useGameplayStore.getState().ui, selectedUnitId: MOVER },
  });
  useGameplayStore.setState({ movementIntent: intent });

  useGameplayStore.getState().commitComposedMovement(intent, MovementType.Walk);

  const state = useGameplayStore.getState();
  const appended = (state.session?.events ?? [])
    .slice(before)
    .map((event) => event.type);
  return { state, appended, intent, origin };
}

describe('composed walk returning to its origin', () => {
  beforeEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
  });

  afterEach(() => {
    useGameplayStore.getState().reset();
    useAnimationQueue.getState().reset();
  });

  it('cannot be confirmed back onto an origin a same-elevation friendly Mek still holds', () => {
    const session = returnToOriginSession('mek');
    expect(session.currentState.sequencedTurns).toBe(true);
    expect(session.currentState.units[FRIEND].position).toEqual(
      session.currentState.units[MOVER].position,
    );

    const { state, appended, intent, origin } = commitLoop(session);

    expect(appended).toEqual([GameEventType.MovementInvalid]);
    expect(appended).not.toContain(GameEventType.MovementDeclared);
    expect(state.session?.currentState.units[MOVER].position).toEqual(origin);
    expect(state.movementIntent).toEqual({
      items: intent.items,
      lockedMode: null,
    });
    expect(state.plannedMovement).toBeNull();
    expect(state.ui.selectedUnitId).toBe(MOVER);
  });

  it('confirms the same loop from an unshared origin', () => {
    const session = returnToOriginSession('none');
    expect(session.currentState.sequencedTurns).toBe(true);

    const { state, appended, origin } = commitLoop(session);

    expect(appended).toContain(GameEventType.MovementDeclared);
    expect(appended).not.toContain(GameEventType.MovementInvalid);
    expect(state.session?.currentState.units[MOVER].position).toEqual(origin);
    expect(state.session?.currentState.units[MOVER].facing).toBe(
      Facing.Southwest,
    );
    expect(state.movementIntent).toEqual({ items: [], lockedMode: null });
  });
});
