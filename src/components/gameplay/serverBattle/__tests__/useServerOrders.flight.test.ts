import { act, renderHook } from '@testing-library/react';

import { flightBattle } from '@/components/gameplay/FlightOrders/__tests__/flightBattle.test-helpers';

import { useServerOrders } from '../useServerOrders';

const session = flightBattle();
const weaponsOf = () => [];
const tonnageOf = () => 0;
const orders = { velocity: 2, altitude: 5, turns: [] };

function draftFor(actor: string | null) {
  const send = jest.fn();
  const { result } = renderHook(() =>
    useServerOrders(session, actor, 'turn-1', send, weaponsOf, tonnageOf),
  );
  return { send, store: result.current };
}

it('sends the flight orders of the acting aircraft', () => {
  const { send, store } = draftFor('fighter');
  act(() => store.getState().commitFlight('fighter', orders));
  expect(send).toHaveBeenCalledWith({
    kind: 'Fly',
    unitId: 'fighter',
    orders,
  });
});

it('sends a pass to fly straight on', () => {
  const { send, store } = draftFor('fighter');
  act(() => store.getState().commitFlight('fighter', null));
  expect(send).toHaveBeenCalledWith({ kind: 'Pass', unitId: 'fighter' });
});

it('sends nothing for a unit that does not act', () => {
  const { send, store } = draftFor(null);
  act(() => store.getState().commitFlight('fighter', orders));
  expect(send).not.toHaveBeenCalled();
});
