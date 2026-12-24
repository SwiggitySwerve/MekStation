import { renderHook } from '@testing-library/react';

import type { IGameSession } from '@/types/gameplay';

import { GamePhase } from '@/types/gameplay';

import { useServerOrders } from '../useServerOrders';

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
});
