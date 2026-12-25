import { renderHook } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay';

import { GamePhase, GameSide } from '@/types/gameplay';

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
