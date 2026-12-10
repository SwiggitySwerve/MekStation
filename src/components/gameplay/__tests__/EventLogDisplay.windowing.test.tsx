/**
 * Perf P3 (PARITY-PLAN §204 option a): the windowed event log.
 *
 * jsdom has no layout, so every row takes the estimated height and the
 * viewport is `maxHeight`; the window arithmetic is the same as in a
 * browser, only the measured heights differ.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import React from 'react';

import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import {
  ESTIMATED_ROW_HEIGHT,
  FULL_RENDER_MAX_ROWS,
  OVERSCAN_ROWS,
} from '@/components/gameplay/useEventLogWindow';

import {
  ACTORS,
  fullRenderRows,
  makeLog,
  mountedRowIds,
  scrollLog,
  scrollThroughLog,
} from './EventLogDisplay.windowing.test-helpers';

const MAX_HEIGHT = 150; // the play page's feed slot
const VISIBLE_ROWS = Math.ceil(MAX_HEIGHT / ESTIMATED_ROW_HEIGHT);
// A scroll offset between rows shows one extra partial row.
const MOUNTED_BOUND = VISIBLE_ROWS + 1 + 2 * OVERSCAN_ROWS;

function renderLog(
  count: number,
  props: Partial<React.ComponentProps<typeof EventLogDisplay>> = {},
) {
  const events = makeLog(count);
  const utils = render(
    <EventLogDisplay
      events={events}
      actorLookup={ACTORS}
      maxHeight={MAX_HEIGHT}
      {...props}
    />,
  );
  return { events, ...utils };
}

function list(): HTMLElement {
  return screen.getByRole('list', { name: 'Event Log' });
}

function announcer(): string {
  return screen.getByTestId('event-log-announcer').textContent ?? '';
}

describe('row identity: the windowed rows are today’s rows', () => {
  it.each([50, 2000])(
    'scrolling through %i events renders every row exactly as the unwindowed log did',
    (count) => {
      const { events } = renderLog(count);
      const expected = fullRenderRows(events, ACTORS);
      const seen = scrollThroughLog(
        count * ESTIMATED_ROW_HEIGHT,
        MAX_HEIGHT / 2,
      );
      expect(seen.size).toBe(expected.length);
      for (const [id, html] of expected) {
        expect(seen.get(id)).toBe(html);
      }
    },
  );

  it('keeps the newest-first order inside the window', () => {
    const { events } = renderLog(2000);
    const order = fullRenderRows(events, ACTORS).map(([id]) => id);
    scrollLog(700 * ESTIMATED_ROW_HEIGHT);
    const mounted = mountedRowIds();
    const start = order.indexOf(mounted[0]);
    expect(mounted).toEqual(order.slice(start, start + mounted.length));
  });
});

describe('windowing bounds the mounted rows', () => {
  it.each([2000, 5000])('mounts a bounded window at %i events', (count) => {
    renderLog(count);
    expect(mountedRowIds().length).toBeLessThanOrEqual(MOUNTED_BOUND);
    scrollLog((count / 2) * ESTIMATED_ROW_HEIGHT);
    expect(mountedRowIds().length).toBeLessThanOrEqual(MOUNTED_BOUND);
    scrollLog(count * ESTIMATED_ROW_HEIGHT);
    expect(mountedRowIds().length).toBeLessThanOrEqual(MOUNTED_BOUND);
    // The full count is still exposed to assistive technology.
    const items = within(list()).getAllByRole('listitem');
    expect(items[0]).toHaveAttribute('aria-setsize', String(count));
  });

  it(`mounts every row at or under ${FULL_RENDER_MAX_ROWS} events`, () => {
    renderLog(FULL_RENDER_MAX_ROWS);
    expect(mountedRowIds()).toHaveLength(FULL_RENDER_MAX_ROWS);
  });

  it('pads the list so the scroll height is the whole log', () => {
    renderLog(2000);
    const style = list().style;
    expect(parseFloat(style.paddingTop)).toBe(0);
    expect(parseFloat(style.paddingBottom)).toBe(
      (2000 - mountedRowIds().length) * ESTIMATED_ROW_HEIGHT,
    );
  });
});

describe('newest event stays in view', () => {
  it('shows an appended event at the top of a windowed log', () => {
    const { events, rerender } = renderLog(2000);
    const next = makeLog(2001)[2000];
    rerender(
      <EventLogDisplay
        events={[...events, next]}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(mountedRowIds()[0]).toBe(next.id);
    expect(within(list()).getAllByRole('listitem')[0]).toHaveAttribute(
      'aria-setsize',
      '2001',
    );
  });

  it('reopens at the newest event after a collapse', () => {
    renderLog(2000);
    fireEvent.keyDown(list(), { key: 'End' });
    expect(mountedRowIds()).toContain('ev-0');
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    expect(mountedRowIds()[0]).toBe('ev-1999');
    expect(mountedRowIds().length).toBeLessThanOrEqual(MOUNTED_BOUND);
  });

  it('does not announce new events', () => {
    const { events, rerender } = renderLog(2000);
    fireEvent.keyDown(list(), { key: 'PageDown' });
    const before = announcer();
    rerender(
      <EventLogDisplay
        events={makeLog(2001)}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(events).toHaveLength(2000);
    expect(announcer()).toBe(before);
  });
});

describe('keyboard paging', () => {
  it('pages, jumps to the ends and announces the position', () => {
    renderLog(2000);
    list().focus();

    fireEvent.keyDown(list(), { key: 'End' });
    expect(mountedRowIds()).toContain('ev-0'); // oldest
    expect(announcer()).toMatch(/^Events \d+ to 2000 of 2,000$/);

    fireEvent.keyDown(list(), { key: 'Home' });
    expect(mountedRowIds()[0]).toBe('ev-1999'); // newest
    expect(announcer()).toBe(`Events 1 to ${VISIBLE_ROWS} of 2,000`);

    fireEvent.keyDown(list(), { key: 'PageDown' });
    const pageRows = Math.floor(MAX_HEIGHT / ESTIMATED_ROW_HEIGHT) - 1;
    expect(announcer()).toMatch(new RegExp(`^Events ${pageRows + 1} to `));

    fireEvent.keyDown(list(), { key: 'PageUp' });
    expect(announcer()).toMatch(/^Events 1 to /);

    fireEvent.keyDown(list(), { key: 'ArrowDown' });
    expect(announcer()).toMatch(/^Events 2 to /);
    fireEvent.keyDown(list(), { key: 'ArrowUp' });
    expect(announcer()).toMatch(/^Events 1 to /);
  });

  it('moves focus between focusable rows, mounting the target first', () => {
    renderLog(2000, { onRowFocus: jest.fn() });
    const rows = () => screen.getAllByTestId('event-row');
    act(() => rows()[0].focus());

    fireEvent.keyDown(rows()[0], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(rows()[1]);
    expect(announcer()).toBe('Event 2 of 2,000');

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'End' });
    expect(document.activeElement).toHaveAttribute('data-event-id', 'ev-0');
    expect(announcer()).toBe('Event 2000 of 2,000');

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: 'Home' });
    expect(document.activeElement).toHaveAttribute('data-event-id', 'ev-1999');
  });

  it('leaves Enter on a row to the row', () => {
    const onRowFocus = jest.fn();
    renderLog(2000, { onRowFocus });
    const row = screen.getAllByTestId('event-row')[0];
    fireEvent.keyDown(row, { key: 'Enter' });
    expect(onRowFocus).toHaveBeenCalledWith('ev-1999', 'atlas');
  });
});

describe('search reaches every row', () => {
  function search(query: string): void {
    fireEvent.change(screen.getByLabelText('Search Event Log'), {
      target: { value: query },
    });
  }
  function count(): string {
    return screen.getByTestId('event-log-search-count').textContent ?? '';
  }
  function activeRowId(): string | null | undefined {
    return document
      .querySelector('[role="listitem"][aria-current="true"]')
      ?.querySelector('[data-testid="event-row"]')
      ?.getAttribute('data-event-id');
  }

  it('finds an unmounted old row, mounts it and marks it', () => {
    renderLog(2000);
    expect(mountedRowIds()).not.toContain('ev-1');
    // ev-1 is the only turn-1 movement-phase row with an actor: the search
    // text is what the row shows (turn, phase, actor, text), space-joined.
    search('T1 Move ATL-7K');
    expect(count()).toBe('1 of 1');
    expect(activeRowId()).toBe('ev-1');
    expect(mountedRowIds()).toContain('ev-1');
    expect(announcer()).toBe('Match 1 of 1');
  });

  it('steps next and previous across unmounted rows, wrapping', () => {
    renderLog(2000);
    search('HBK-4G');
    const total = Number(count().split(' of ')[1]);
    expect(total).toBeGreaterThan(MOUNTED_BOUND);
    expect(count()).toBe(`1 of ${total}`);
    const first = activeRowId();

    fireEvent.click(screen.getByRole('button', { name: 'Previous Match' }));
    expect(count()).toBe(`${total} of ${total}`);
    expect(mountedRowIds()).toContain(activeRowId());
    expect(announcer()).toBe(`Match ${total} of ${total}`);

    fireEvent.click(screen.getByRole('button', { name: 'Next Match' }));
    expect(count()).toBe(`1 of ${total}`);
    expect(activeRowId()).toBe(first);

    const input = screen.getByLabelText('Search Event Log');
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(count()).toBe(`2 of ${total}`);
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true });
    expect(count()).toBe(`1 of ${total}`);
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(count()).toBe('');
    expect(activeRowId()).toBeUndefined();
  });

  it('says when nothing matches and disables stepping', () => {
    renderLog(2000);
    search('no such event');
    expect(count()).toBe('No Matches');
    expect(announcer()).toBe('No Matches');
    expect(screen.getByRole('button', { name: 'Next Match' })).toBeDisabled();
  });

  it('searches within the current filter', () => {
    const filter = { unitId: 'locust' };
    const { events } = renderLog(2000, { filter });
    const rowsShowing = (rows: Array<[string, string]>, text: string) =>
      rows.filter(([, html]) => html.includes(text)).length;
    const filtered = fullRenderRows(events, ACTORS, filter);
    const all = fullRenderRows(events, ACTORS);
    // The filter drops rows that show ATL-7K (atlas attacking or hit by others).
    expect(rowsShowing(filtered, 'ATL-7K')).toBeLessThan(
      rowsShowing(all, 'ATL-7K'),
    );
    for (const query of ['LCT-1V', 'ATL-7K']) {
      search(query);
      const expected = rowsShowing(filtered, query);
      expect(count()).toBe(expected === 0 ? 'No Matches' : `1 of ${expected}`);
    }
  });

  it('keeps the active match on its event when an event arrives', () => {
    const { rerender } = renderLog(2000);
    search('HBK-4G');
    const active = activeRowId();
    rerender(
      <EventLogDisplay
        events={makeLog(2001)}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(activeRowId()).toBe(active);
  });
});

describe('windowed rows redraw when what they show changes', () => {
  function shownActors(): string[] {
    return screen
      .getAllByTestId('event-row')
      .slice(0, 6)
      .map(
        (row) =>
          row.querySelector('[data-testid="event-actor"]')?.textContent ?? '',
      );
  }

  it('shows an actor rename on unchanged events', () => {
    const { events, rerender } = renderLog(2000);
    expect(shownActors()).toContain('ATL-7K');
    rerender(
      <EventLogDisplay
        events={events}
        actorLookup={{ ...ACTORS, atlas: 'Renamed' }}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(shownActors()).toContain('Renamed');
    expect(shownActors()).not.toContain('ATL-7K');
  });

  it('shows a correction under the same id', () => {
    const { events, rerender } = renderLog(2000);
    const newest = events[events.length - 1];
    const corrected = { ...newest, turn: 999 };
    rerender(
      <EventLogDisplay
        events={[...events.slice(0, -1), corrected]}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(
      within(screen.getAllByTestId('event-row')[0]).getByTestId('event-turn'),
    ).toHaveTextContent('T999');
  });

  it('shows a rewind that drops the scrolled-to rows', () => {
    const { events, rerender } = renderLog(2000);
    fireEvent.keyDown(list(), { key: 'End' });
    rerender(
      <EventLogDisplay
        events={events.slice(0, 300)}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    const ids = mountedRowIds();
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.every((id) => Number(id.slice(3)) < 300)).toBe(true);
    expect(within(list()).getAllByRole('listitem')[0]).toHaveAttribute(
      'aria-setsize',
      '300',
    );
  });
});
