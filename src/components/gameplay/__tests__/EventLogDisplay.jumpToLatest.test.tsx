/**
 * The floating event log's "Jump to latest" action: shown only after the
 * reader scrolls away from the newest events in the open drawer, it returns
 * the log to the newest event and keeps focus inside the drawer. The inline
 * log and the closed log show no such action.
 *
 * @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';

import {
  ACTORS,
  makeLog,
  mountedRowIds,
  scrollLog,
} from './EventLogDisplay.windowing.test-helpers';

type Props = Partial<React.ComponentProps<typeof EventLogDisplay>>;

function renderFloating(count: number, props: Props = {}) {
  const events = makeLog(count);
  const utils = render(
    <EventLogDisplay
      events={events}
      actorLookup={ACTORS}
      floating
      collapsed
      {...props}
    />,
  );
  return { ...utils, events };
}

const trigger = () => screen.getByRole('button', { name: 'Event log' });
const jump = () => screen.queryByRole('button', { name: 'Jump to latest' });

describe('EventLogDisplay floating jump to latest', () => {
  it('stays hidden while the newest events are in view', () => {
    renderFloating(2000);
    fireEvent.click(trigger());
    expect(jump()).toBeNull();
    scrollLog(10);
    expect(jump()).toBeNull();
  });

  it('appears after scrolling away and returns to the newest event', () => {
    renderFloating(2000);
    fireEvent.click(trigger());
    scrollLog(28 * 500);
    expect(mountedRowIds()).not.toContain('ev-1999');
    const button = jump();
    expect(button).not.toBeNull();
    expect(screen.getByRole('dialog')).toContainElement(button);

    fireEvent.click(button as HTMLElement);
    expect(mountedRowIds()[0]).toBe('ev-1999');
    expect(screen.getByTestId('event-log-content').scrollTop).toBe(0);
    expect(jump()).toBeNull();
    // The action vanished, so focus lands on the list, still in the drawer.
    expect(screen.getByTestId('event-log-list')).toHaveFocus();
    expect(screen.getByTestId('event-log-announcer')).toHaveTextContent(
      /^Events 1 to \d+ of 2,000$/,
    );
  });

  it('keeps the reading position and the action while events append', () => {
    const { events, rerender } = renderFloating(2000);
    fireEvent.click(trigger());
    scrollLog(28 * 500);
    const before = mountedRowIds();
    rerender(
      <EventLogDisplay
        events={[...events, ...makeLog(2003).slice(2000)]}
        actorLookup={ACTORS}
        floating
        collapsed={false}
      />,
    );
    expect(mountedRowIds()).toEqual(before);
    fireEvent.click(jump() as HTMLElement);
    expect(mountedRowIds()[0]).toBe('ev-2002');
  });

  it('shows nothing while closed and reopens at the newest event', () => {
    renderFloating(2000);
    expect(jump()).toBeNull();
    fireEvent.click(trigger());
    scrollLog(28 * 500);
    expect(jump()).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Close event log' }));
    expect(jump()).toBeNull();
    fireEvent.click(trigger());
    expect(jump()).toBeNull();
  });

  it('leaves the inline log without the action', () => {
    render(<EventLogDisplay events={makeLog(2000)} actorLookup={ACTORS} />);
    scrollLog(28 * 500);
    expect(jump()).toBeNull();
  });

  it('highlights the active search match row', () => {
    renderFloating(2000);
    fireEvent.click(trigger());
    fireEvent.change(
      screen.getByRole('searchbox', { name: 'Search Event Log' }),
      { target: { value: 'HBK-4G' } },
    );
    const active = screen
      .getAllByRole('listitem')
      .filter((item) => item.getAttribute('aria-current') === 'true');
    expect(active).toHaveLength(1);
    expect(active[0].className).toMatch(/ring-accent/);
  });
});
