/**
 * Accessibility of the event log (perf P3): the windowed list, its keyboard
 * paging, and the search box, in every state a player meets.
 */
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import { axe } from '@/__tests__/helpers/axe';
import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';

import { ACTORS, makeLog } from './EventLogDisplay.windowing.test-helpers';

function renderLog(
  count: number,
  props: Partial<React.ComponentProps<typeof EventLogDisplay>> = {},
) {
  return render(
    <EventLogDisplay
      events={makeLog(count)}
      actorLookup={ACTORS}
      maxHeight={150}
      {...props}
    />,
  );
}

describe('EventLogDisplay accessibility (perf P3)', () => {
  it.each([
    ['an empty log', 0],
    ['a short, fully mounted log', 20],
    ['a long, windowed log', 2000],
  ])('has no axe violations for %s', async (_label, count) => {
    const { container } = renderLog(count);
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no axe violations for the floating trigger and open drawer', async () => {
    const { container } = renderLog(2000, { floating: true, collapsed: true });
    expect(await axe(container)).toHaveNoViolations();
    fireEvent.click(screen.getByRole('button', { name: 'Event log' }));
    expect(screen.getByRole('dialog', { name: 'Event Log' })).toBeVisible();
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no axe violations with focusable rows', async () => {
    const { container } = renderLog(2000, { onRowFocus: jest.fn() });
    expect(await axe(container)).toHaveNoViolations();
  });

  it('has no axe violations mid-search and after paging', async () => {
    const { container } = renderLog(2000);
    fireEvent.change(screen.getByLabelText('Search Event Log'), {
      target: { value: 'HBK-4G' },
    });
    fireEvent.keyDown(screen.getByRole('list', { name: 'Event Log' }), {
      key: 'End',
    });
    expect(await axe(container)).toHaveNoViolations();
  });

  it('names every control and exposes the full row count', () => {
    renderLog(2000);
    const list = screen.getByRole('list', { name: 'Event Log' });
    expect(list).toHaveAttribute('tabindex', '0');
    const items = screen.getAllByRole('listitem');
    expect(items[0]).toHaveAttribute('aria-posinset', '1');
    expect(items[0]).toHaveAttribute('aria-setsize', '2000');
    expect(screen.getByRole('searchbox', { name: 'Search Event Log' })).toBe(
      screen.getByTestId('event-log-search'),
    );
    expect(
      screen.getByRole('button', { name: 'Previous Match' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Next Match' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('');
  });
});
