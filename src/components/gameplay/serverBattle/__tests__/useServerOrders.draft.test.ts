import { renderHook } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay';

import {
  addPostureActionReducer,
  INITIAL_MOVEMENT_INTENT_STATE,
  setFinalFacingReducer,
} from '@/lib/battle-session/planning/movementIntent';
import { campaignActionSchema } from '@/lib/campaign/battle/campaignAction';
import {
  declareMovementIntent,
  toServerIntent,
} from '@/lib/multiplayer/gameIntentMap';
import {
  Facing,
  GamePhase,
  GameSide,
  MovementType,
  type PostureActionType,
} from '@/types/gameplay';

import { serverOrderKey, useServerOrders } from '../useServerOrders';

const session = {
  currentState: { phase: GamePhase.Movement, units: {} },
} as unknown as IGameSession;
const send = jest.fn();
const weaponsOf = () => [];
const tonnageOf = () => undefined;

describe('the draft store behind a server-owned activation', () => {
  it('keeps one draft per order key and never renders the previous one', () => {
    const rendered: { key: string; store: unknown }[] = [];
    const { result, rerender } = renderHook(
      ({ orderKey }) => {
        const store = useServerOrders(
          session,
          'unit-1',
          orderKey,
          send,
          weaponsOf,
          tonnageOf,
        );
        rendered.push({ key: orderKey, store });
        return store;
      },
      { initialProps: { orderKey: 'turn-1' } },
    );
    const first = result.current;
    rerender({ orderKey: 'turn-1' });
    expect(result.current).toBe(first);

    rerender({ orderKey: 'turn-2' });
    const second = result.current;
    expect(second).not.toBe(first);
    // A stale store in even one render would show the last unit's draft.
    expect(
      rendered.filter((r) => r.key === 'turn-2' && r.store === first),
    ).toEqual([]);
    rerender({ orderKey: 'turn-2' });
    expect(result.current).toBe(second);
  });

  it.each<[PostureActionType, object]>([
    ['CAREFUL_STAND', { standUpMode: 'careful' }],
    ['HULL_DOWN', { hullDownEntryAttempt: true }],
    ['GO_PRONE', { goProneAttempt: true }],
    ['EVADE', { movementType: MovementType.Evade }],
  ])('sends a drafted %s to the server', (action, ordered) => {
    const moving = {
      currentState: {
        phase: GamePhase.Movement,
        units: {
          'unit-1': { position: { q: 0, r: 0 }, facing: Facing.North },
        },
      },
    } as unknown as IGameSession;
    const sent = jest.fn();
    const { result } = renderHook(() =>
      useServerOrders(moving, 'unit-1', 'key', sent, weaponsOf, tonnageOf),
    );

    result.current
      .getState()
      .commitComposedMovement(
        addPostureActionReducer(INITIAL_MOVEMENT_INTENT_STATE, action, 0),
        MovementType.Walk,
      );

    const order = sent.mock.lastCall?.[0];
    expect(order).toMatchObject(ordered);
    expect(campaignActionSchema.parse(order)).toMatchObject(ordered);
    // The message the hosted client puts on the wire keeps it too.
    const { kind: _, ...payload } = order;
    expect(
      toServerIntent(declareMovementIntent('peer', payload)),
    ).toMatchObject(ordered);
  });

  // MoveStep.java:2437-2445: a turn does not get a hull-down unit up.
  it.each([
    [{ hullDown: true }, true],
    [{}, undefined],
  ])(
    'sends the turn in place of a unit %j as staying down: %s',
    (down, stays) => {
      const turning = {
        currentState: {
          phase: GamePhase.Movement,
          units: {
            'unit-1': {
              position: { q: 0, r: 0 },
              facing: Facing.North,
              ...down,
            },
          },
        },
      } as unknown as IGameSession;
      const sent = jest.fn();
      const { result } = renderHook(() =>
        useServerOrders(turning, 'unit-1', 'key', sent, weaponsOf, tonnageOf),
      );

      result.current
        .getState()
        .commitComposedMovement(
          setFinalFacingReducer(
            INITIAL_MOVEMENT_INTENT_STATE,
            Facing.Northeast,
            1,
            Facing.North,
          ),
          MovementType.Walk,
        );

      const order = sent.mock.lastCall?.[0];
      expect(order).toMatchObject({
        to: { q: 0, r: 0 },
        facing: Facing.Northeast,
      });
      expect(order.stayProne).toBe(stays);
      const { kind: _, ...payload } = campaignActionSchema.parse(
        order,
      ) as typeof order;
      expect(
        toServerIntent(declareMovementIntent('peer', payload)),
      ).toMatchObject({
        facing: Facing.Northeast,
        ...(stays && { stayProne: true }),
      });
    },
  );

  it('starts a new draft when the same unit is up again after a cut-short move', () => {
    const upAgain = (movingOnAfterFall?: { mpSpent: number }) =>
      serverOrderKey(
        {
          id: 'battle',
          events: [],
          currentState: {
            turn: 1,
            phase: GamePhase.Movement,
            activationIndex: 0,
            units: { 'unit-1': { movingOnAfterFall } },
          },
        } as unknown as IGameSession,
        GameSide.Player,
        'unit-1',
      );
    const keys = [upAgain(), upAgain({ mpSpent: 3 }), upAgain({ mpSpent: 5 })];
    expect(new Set(keys).size).toBe(3);
    expect(upAgain({ mpSpent: 3 })).toBe(keys[1]);
  });
});
