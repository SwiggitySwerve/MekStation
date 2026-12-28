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
  BattleRefusals,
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
          <BattleMessage priority="waiting">Waiting for Bravo</BattleMessage>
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
  expect(screen.getByText('Waiting for Bravo')).toBeVisible();
  const unread = screen.getByRole('button', { name: 'Show 1 unread message' });
  expect(unread.querySelector('[data-icon-name="inbox"]')).not.toBeNull();
  fireEvent.click(unread);
  expect(
    within(list)
      .getAllByRole('listitem')
      .map((row) => row.textContent),
  ).toEqual(['Waiting for Bravo', 'Host returned']);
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

it('shows one refusal by the command and clears it on the next valid action', () => {
  const fallback = jest.fn();
  const stop = receiveBattleFeedback(fallback, 'outside');
  const root = React.createRef<HTMLDivElement>();
  const refusal = {
    message: 'Cannot move',
    variant: 'error',
    duration: 8000,
  } as const;
  const view = render(
    <BattleMessageProvider>
      <div ref={root}>
        <BattleMessages expanded={false} />
        <BattleMessage priority="blocked">Rewind?</BattleMessage>
        <BattleRefusals root={root} />
        <button onClick={() => reportBattleFeedback(refusal)}>Move</button>
        <button disabled>Disabled</button>
        <button>Turn</button>
      </div>
    </BattleMessageProvider>,
  );
  const click = (name: string) =>
    fireEvent.click(screen.getByRole('button', { name }));
  click('Move');
  expect(fallback).not.toHaveBeenCalled();
  expect(
    screen.getByText('Cannot move').closest('[data-battle-window]'),
  ).toHaveAttribute('data-battle-window', 'orders');
  expect(screen.getByText('Rewind?')).toBeVisible();
  click('Move');
  expect(screen.getAllByText('Cannot move')).toHaveLength(1);
  act(() => reportBattleFeedback({ ...refusal, message: 'Invalid turn' }));
  expect(screen.queryByText('Cannot move')).toBeNull();
  click('Disabled');
  expect(screen.getByText('Invalid turn')).toBeVisible();
  click('Turn');
  expect(screen.queryByText('Invalid turn')).toBeNull();
  expect(screen.getByText('Rewind?')).toBeVisible();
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

it('restores the draft reason when a later refusal goes away', () => {
  const root = React.createRef<HTMLDivElement>();
  const show = (late: boolean) => (
    <BattleMessageProvider>
      <div ref={root}>
        <BattleRefusals root={root} />
        <BattleMessage priority="refusal">Move declined</BattleMessage>
        {late && <BattleMessage priority="refusal">Invalid turn</BattleMessage>}
      </div>
    </BattleMessageProvider>
  );
  const view = render(show(false));
  expect(screen.getByText('Move declined')).toBeVisible();
  view.rerender(show(true));
  expect(screen.queryByText('Move declined')).toBeNull();
  expect(screen.getByText('Invalid turn')).toBeVisible();
  view.rerender(show(false));
  expect(screen.getByText('Move declined')).toBeVisible();
});
