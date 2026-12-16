/** @spec openspec/specs/tactical-map-interface/spec.md */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import type { TacticalLensId } from '@/types/gameplay/TacticalLensInterfaces';

import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import { GameplayMapTools } from '@/components/gameplay/GameplayLayout.mapTools';
import { TacticalCommandShell } from '@/components/gameplay/TacticalCommandShell';

import { ACTORS, makeLog } from './EventLogDisplay.windowing.test-helpers';

function Tools(): React.ReactElement {
  const [logCollapsed, setLogCollapsed] = React.useState(true);
  const [activeLens, setActiveLens] = React.useState<TacticalLensId | null>(
    null,
  );
  const [lensIntensity, setLensIntensity] = React.useState(0.5);
  return (
    <GameplayMapTools
      lensState={{ activeLens, setActiveLens, lensIntensity, setLensIntensity }}
      logCollapsed={logCollapsed}
      onLogCollapsedChange={setLogCollapsed}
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
    lens: () => screen.getByRole('button', { name: /map lenses$/ }),
    log: () => screen.getByRole('button', { name: /^Event Log/ }),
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

  it('closes the log without pulling focus off the lens toggle', async () => {
    const { lens, log } = renderTools();
    await userEvent.click(log());
    act(() => lens().focus());
    escape(lens());
    expect(log()).toHaveAttribute('aria-expanded', 'false');
    expect(lens()).toHaveFocus();
  });

  it('returns focus to the lens toggle when Escape closes lenses from inside the tray', async () => {
    const { lens } = renderTools();
    await userEvent.click(lens());
    const option = screen.getAllByRole('button', { pressed: false })[0];
    act(() => option.focus());
    escape(option);
    expect(screen.queryByTestId('tactical-lens-controls')).toBeNull();
    expect(lens()).toHaveAttribute('aria-expanded', 'false');
    expect(lens()).toHaveFocus();
  });

  it('closes lenses without pulling focus off the log toggle', async () => {
    const { lens, log } = renderTools();
    await userEvent.click(lens());
    act(() => log().focus());
    escape(log());
    expect(lens()).toHaveAttribute('aria-expanded', 'false');
    expect(log()).toHaveFocus();
  });

  it('ignores Escape from controls outside the tools', async () => {
    const { lens } = renderTools();
    await userEvent.click(lens());
    const outside = screen.getByRole('button', { name: 'Outside' });
    act(() => outside.focus());
    escape(outside);
    expect(lens()).toHaveAttribute('aria-expanded', 'true');
    expect(outside).toHaveFocus();
  });

  it('keeps focus on each toggle when it is clicked closed', async () => {
    const { lens, log } = renderTools();
    await userEvent.click(lens());
    await userEvent.click(lens());
    expect(lens()).toHaveAttribute('aria-expanded', 'false');
    expect(lens()).toHaveFocus();
    await userEvent.click(log());
    await userEvent.click(log());
    expect(log()).toHaveAttribute('aria-expanded', 'false');
    expect(log()).toHaveFocus();
  });

  it('tabs from the lens toggle through the open tray to the log toggle', async () => {
    const { lens, log } = renderTools();
    await userEvent.click(lens());
    const options = screen.getAllByRole('button', { pressed: false });
    await userEvent.tab();
    expect(options[0]).toHaveFocus();
    for (let i = 1; i < options.length; i += 1) await userEvent.tab();
    await userEvent.tab();
    expect(log()).toHaveFocus();
    expect(lens()).toHaveAttribute('aria-expanded', 'true');
  });
});
