import { act, fireEvent, render, screen, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import React from 'react';

import {
  reportBattleFeedback,
  receiveBattleFeedback,
} from '@/stores/battleFeedback';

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
    screen.getByRole('button', { name: 'Show 1 unread message' }),
  );
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual(['No path to that hex', 'Host returned']);
});

it('does not count a visible notice as unread', () => {
  render(
    <BattleMessageProvider>
      <MessageToggle open={false} onClick={jest.fn()} />
      <BattleMessages expanded={false} />
      <BattleMessage priority="waiting">Waiting for Bravo</BattleMessage>
    </BattleMessageProvider>,
  );
  expect(screen.getByText('Waiting for Bravo')).toBeVisible();
  expect(screen.queryByRole('button')).toBeNull();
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

it('routes store refusals into one live list and releases the listener on unmount', () => {
  const fallback = jest.fn();
  const stop = receiveBattleFeedback(fallback, 'outside');
  const view = render(
    <BattleMessageProvider>
      <BattleMessages expanded />
    </BattleMessageProvider>,
  );
  const refusal = {
    message: 'Cannot move',
    variant: 'error',
    duration: 8000,
  } as const;
  act(() => {
    reportBattleFeedback(refusal);
    reportBattleFeedback(refusal);
    reportBattleFeedback({ ...refusal, message: 'Host unavailable' });
  });
  expect(fallback).not.toHaveBeenCalled();
  expect(screen.getAllByRole('list')).toHaveLength(1);
  expect(screen.getAllByRole('listitem')).toHaveLength(2);
  expect(screen.getByText('Cannot move')).toBeVisible();
  const refusalRow = screen.getByText('Cannot move').closest('li')!;
  fireEvent.click(within(refusalRow).getByLabelText('Dismiss message'));
  expect(screen.queryByText('Cannot move')).toBeNull();
  view.unmount();
  reportBattleFeedback(refusal);
  expect(fallback).toHaveBeenCalledWith(refusal);
  stop();
});

it('keeps a lost connection ahead of simultaneous loading and new contacts', () => {
  render(
    <BattleMessageProvider>
      <BattleMessages expanded={false} />
      <BattleMessage priority="recovery">Reconnect</BattleMessage>
      <BattleMessage priority="contact">New contact</BattleMessage>
      <BattleMessage priority="waiting">Loading unit data</BattleMessage>
    </BattleMessageProvider>,
  );
  expect(screen.getByText('Reconnect')).toBeVisible();
});

it('shows a new contact ahead of a standing wait and describes folded messages', () => {
  function Notices({ found }: { found: boolean }) {
    return (
      <BattleMessageProvider>
        <MessageToggle open={false} onClick={jest.fn()} />
        <BattleMessages expanded={false} />
        <BattleMessage priority="waiting">A plays for B</BattleMessage>
        {found && <BattleMessage priority="contact">New contact</BattleMessage>}
      </BattleMessageProvider>
    );
  }
  const view = render(<Notices found={false} />);
  view.rerender(<Notices found />);
  expect(screen.getByText('New contact')).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Show 1 unread message' }),
  ).toHaveAccessibleDescription('A plays for B');
  view.rerender(<Notices found={false} />);
  expect(screen.getByText('A plays for B')).toBeVisible();
});
