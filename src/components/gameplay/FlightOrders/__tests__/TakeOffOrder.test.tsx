/** The order that takes an aircraft from the ground into the air. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { TakeOffOrder } from '../TakeOffOrder';
import { flightBattle, gridOf } from './flightBattle.test-helpers';

// jsdom has no `showModal` and no `close`.
beforeAll(() => {
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
  };
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
});

function show(...args: Parameters<typeof flightBattle>) {
  const session = flightBattle(...args);
  const onCommit = jest.fn();
  render(
    <TakeOffOrder
      session={session}
      grid={gridOf(session)}
      unitId="fighter"
      disabled={false}
      onCommit={onCommit}
    />,
  );
  return onCommit;
}

const GROUNDED = { altitude: 0, airborneState: 'grounded' } as const;

const open = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Vertical Take-Off' }));

it('names the roll and the price of a miss before the order is given', () => {
  const onCommit = show(GROUNDED);
  open();
  // Piloting 5 and 2 for a fighter that goes straight up.
  expect(screen.getByTestId('take-off-roll')).toHaveTextContent(
    'Needs 7+ (58%). A miss damages the landing gear',
  );
  expect(onCommit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('take-off-confirm'));
  expect(onCommit).toHaveBeenCalledWith({
    velocity: 1,
    altitude: 1,
    turns: [],
    takeOff: 'vertical',
  });
});

it('says why it cannot take off', () => {
  show(GROUNDED, { shutdown: true });
  open();
  expect(screen.getByText('It is shut down.')).toBeVisible();
  expect(screen.getByTestId('take-off-confirm')).toBeDisabled();
});

it('is not there in the air', () => {
  show();
  expect(
    screen.queryByRole('button', { name: 'Vertical Take-Off' }),
  ).toBeNull();
});
