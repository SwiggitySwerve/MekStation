/** @spec openspec/specs/tactical-map-interface/spec.md */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import { GameplayMapTools } from '@/components/gameplay/GameplayLayout.mapTools';
import { TacticalCommandShell } from '@/components/gameplay/TacticalCommandShell';

import { ACTORS, makeLog } from './EventLogDisplay.windowing.test-helpers';

function Tools(): React.ReactElement {
  const [logCollapsed, setLogCollapsed] = React.useState(true);
  return (
    <GameplayMapTools
      eventLog={
        <EventLogDisplay
          floating
          events={makeLog(20)}
          actorLookup={ACTORS}
          collapsed={logCollapsed}
          onCollapsedChange={setLogCollapsed}
        />
      }
    />
  );
}

function renderTools() {
  render(
    <TacticalCommandShell viewerPlayerId="player-1">
      <button type="button">Outside</button>
      <Tools />
    </TacticalCommandShell>,
  );
  return {
    log: () => screen.getByRole('button', { name: /^Event log$/i }),
  };
}

function escape(target: Element) {
  fireEvent.keyDown(target, { key: 'Escape' });
}

describe('GameplayMapTools focus', () => {
  it('returns focus to the log toggle when Escape closes the log from inside it', async () => {
    const { log } = renderTools();
    await userEvent.click(log());
    const search = screen.getByTestId('event-log-search');
    act(() => search.focus());
    escape(search);
    expect(screen.queryByTestId('event-log-content')).not.toBeInTheDocument();
    expect(log()).toHaveFocus();
  });

  it('lets the search box spend the first Escape on clearing its query', async () => {
    const { log } = renderTools();
    await userEvent.click(log());
    const search = screen.getByTestId('event-log-search');
    await userEvent.type(search, 'atl');
    escape(search);
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    expect(log()).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens the drawer from the keyboard, closes it and returns to the same tab stop', async () => {
    const { log } = renderTools();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Outside' })).toHaveFocus();
    await userEvent.tab();
    expect(log()).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(screen.getByTestId('event-log-search')).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    expect(log()).toHaveFocus();
    await userEvent.keyboard(' ');
    expect(screen.getByTestId('event-log-search')).toHaveFocus();
  });
});
