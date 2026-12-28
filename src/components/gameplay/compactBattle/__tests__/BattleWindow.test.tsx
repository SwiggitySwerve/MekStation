import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import {
  BattleMessageProvider,
  BattleMessage,
  BattleMessages,
  MessageToggle,
  BattleWindow,
} from '../BattleWindow';

it('folds to the urgent row, preserves actions and shows the next message on dismissal', () => {
  const dismiss = jest.fn();
  function Round() {
    const [open, setOpen] = React.useState(false);
    const [blocked, setBlocked] = React.useState(true);
    return (
      <BattleMessageProvider>
        <BattleWindow at="round">
          <MessageToggle open={open} onClick={() => setOpen(!open)} />
          <BattleMessages expanded={open} />
          <BattleMessage>Host returned</BattleMessage>
          {blocked && (
            <BattleMessage
              priority="blocked"
              onDismiss={() => {
                dismiss();
                setBlocked(false);
              }}
            >
              Connection lost
            </BattleMessage>
          )}
          <BattleMessage priority="refusal">No path to that hex</BattleMessage>
        </BattleWindow>
      </BattleMessageProvider>
    );
  }
  render(<Round />);
  const list = screen.getByRole('list');
  expect(within(list).getAllByRole('listitem')).toHaveLength(1);
  expect(screen.getByRole('alert')).toHaveTextContent('Connection lost');
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss message' }));
  expect(dismiss).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('alert')).toHaveTextContent('No path to that hex');
  fireEvent.click(
    screen.getByRole('button', { name: 'Show 2 unread messages' }),
  );
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual(['No path to that hex', 'Host returned']);
});

it('keeps ordinary news out of the play area until the player opens messages', () => {
  render(
    <BattleMessageProvider>
      <BattleWindow at="round">
        <BattleMessages expanded={false} />
        <BattleMessage>Bea returned</BattleMessage>
      </BattleWindow>
    </BattleMessageProvider>,
  );
  expect(screen.getByText('Bea returned')).not.toBeVisible();
});
