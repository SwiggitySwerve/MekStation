import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { flightBattle } from '@/components/gameplay/FlightOrders/__tests__/flightBattle.test-helpers';
import { toServerIntent } from '@/lib/multiplayer/gameIntentMap';
import { FlyIntentSchema } from '@/types/multiplayer/Protocol';

import type { IActionControlContext } from '../NetworkedGameSurface.actionContext';

import { MoveOrder } from '../NetworkedMoveOrder';

it('sends flight orders, not a move, for an aircraft in flight', () => {
  const onSendIntent = jest.fn();
  const context = {
    session: flightBattle(),
    authorPeerId: 'peer',
    onSendIntent,
    selectedHex: null,
    enabled: true,
    describedBy: undefined,
  } as unknown as IActionControlContext;
  render(<MoveOrder id="fighter" context={context} />);

  expect(screen.queryByTestId('declare-movement-button')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Fly' }));
  fireEvent.click(screen.getByRole('button', { name: 'Fly Straight On' }));

  const sent = onSendIntent.mock.calls.map(([intent]) =>
    toServerIntent(intent),
  );
  expect(sent[0]).toMatchObject({
    kind: 'Fly',
    unitId: 'fighter',
    orders: { velocity: 1, altitude: 5, turns: [] },
  });
  expect(sent[1]).toMatchObject({ kind: 'Pass', unitId: 'fighter' });
});

it('sends the take-off of an aircraft on the ground, which may also taxi', () => {
  const onSendIntent = jest.fn();
  const context = {
    session: flightBattle({ altitude: 0, airborneState: 'grounded' }),
    authorPeerId: 'peer',
    onSendIntent,
    selectedHex: null,
    enabled: true,
    describedBy: undefined,
  } as unknown as IActionControlContext;
  render(<MoveOrder id="fighter" context={context} />);

  expect(screen.getByTestId('declare-movement-button')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Vertical Take-Off' }));
  expect(screen.queryByTestId('declare-movement-button')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Vertical Take-Off' }));

  const [[sent]] = onSendIntent.mock.calls;
  // The server's own schema accepts it.
  expect(FlyIntentSchema.parse(toServerIntent(sent))).toMatchObject({
    unitId: 'fighter',
    orders: { velocity: 1, altitude: 1, takeOff: 'vertical' },
  });
});
