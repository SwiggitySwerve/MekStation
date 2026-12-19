/**
 * Perf P3 review round 2: the windowed event log against measured row
 * heights. jsdom has no layout (every offsetHeight is 0), so these tests
 * give each row item a browser-like height: 28 px for a one-line row and
 * 48 px for a row whose text wraps. A row's position in the content is then
 * the list's top padding plus the mounted rows above it, as in a browser.
 */
import { act, fireEvent, render, screen } from '@testing-library/react';
import React, { Profiler } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { EventLogDisplay } from '@/components/gameplay/EventLogDisplay';
import { ESTIMATED_ROW_HEIGHT } from '@/components/gameplay/useEventLogWindow';

import {
  ACTORS,
  makeLog,
  mountedRowIds,
  scrollLog,
} from './EventLogDisplay.windowing.test-helpers';

const MAX_HEIGHT = 150;
const WRAPPED_HEIGHT = 48;

/** Event ids whose row wraps to two lines. */
let wrapped = new Set<string>();
const originalOffsetHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'offsetHeight',
);

beforeEach(() => {
  wrapped = new Set();
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      const id = this.dataset.rowId;
      return id ? heightOf(id) : 0;
    },
  });
});

afterEach(() => {
  if (originalOffsetHeight) {
    Object.defineProperty(
      HTMLElement.prototype,
      'offsetHeight',
      originalOffsetHeight,
    );
  }
});

function heightOf(id: string): number {
  return wrapped.has(id) ? WRAPPED_HEIGHT : ESTIMATED_ROW_HEIGHT;
}

function renderLog(
  events: readonly IGameEvent[],
  props: Partial<React.ComponentProps<typeof EventLogDisplay>> = {},
) {
  return render(
    <EventLogDisplay
      events={events}
      actorLookup={ACTORS}
      maxHeight={MAX_HEIGHT}
      {...props}
    />,
  );
}

function list(): HTMLElement {
  return screen.getByRole('list', { name: 'Event Log' });
}

function scroller(): HTMLElement {
  return screen.getByTestId('event-log-content');
}

function announcer(): string {
  return screen.getByTestId('event-log-announcer').textContent ?? '';
}

/** Content-space top of a mounted row. */
function rowTop(id: string): number {
  let top = parseFloat(list().style.paddingTop) || 0;
  for (const item of Array.from(list().children) as HTMLElement[]) {
    if (item.dataset.rowId === id) return top;
    top += heightOf(item.dataset.rowId ?? '');
  }
  throw new Error(`row ${id} is not mounted`);
}

/** Whether the row is mounted and wholly inside the viewport. */
function inView(id: string): boolean {
  if (!mountedRowIds().includes(id)) return false;
  const top = rowTop(id);
  const scrollTop = scroller().scrollTop;
  return top >= scrollTop && top + heightOf(id) <= scrollTop + MAX_HEIGHT;
}

/** The first mounted row that ends below the viewport's top edge. */
function firstVisibleRowId(): string {
  const scrollTop = scroller().scrollTop;
  const id = mountedRowIds().find(
    (rowId) => rowTop(rowId) + heightOf(rowId) > scrollTop,
  );
  if (!id) throw new Error('no visible row');
  return id;
}

function search(query: string): void {
  fireEvent.change(screen.getByLabelText('Search Event Log'), {
    target: { value: query },
  });
}

function wrapEvery(events: readonly IGameEvent[], nth: number): void {
  events.forEach((event, k) => {
    if (k % nth === 0) wrapped.add(event.id);
  });
}

describe('short logs (every row mounted) whose rows wrap', () => {
  it('End shows the oldest row', () => {
    const events = makeLog(80);
    wrapEvery(events, 2);
    renderLog(events);
    fireEvent.keyDown(list(), { key: 'End' });
    expect(inView('ev-0')).toBe(true);
    expect(announcer()).toMatch(/ to 80 of 80$/);
  });

  it('PageDown reaches the oldest row', () => {
    const events = makeLog(80);
    wrapEvery(events, 2);
    renderLog(events);
    for (let i = 0; i < 40; i++) {
      fireEvent.keyDown(list(), { key: 'PageDown' });
    }
    expect(inView('ev-0')).toBe(true);
  });

  it('a search match on an old row is scrolled into view', () => {
    const events = makeLog(80);
    wrapEvery(events, 2);
    renderLog(events);
    search('T1 Move ATL-7K');
    expect(inView('ev-1')).toBe(true);
  });
});

describe('jumps land in view once the target rows are measured', () => {
  it('a search match among wrapped rows is in view', () => {
    const events = makeLog(2000);
    wrapEvery(events, 1);
    renderLog(events);
    search('T1 Move ATL-7K');
    expect(inView('ev-1')).toBe(true);
  });

  it('announces the measured rows after jumping to new entries that arrived off screen', () => {
    const events = makeLog(2021);
    wrapEvery(events, 1);
    const display = (count: number) => (
      <EventLogDisplay
        events={events.slice(0, count)}
        floating
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />
    );
    const { rerender } = render(display(2000));
    search('T1 Move ATL-7K');
    expect(inView('ev-1')).toBe(true);
    rerender(display(2020));
    expect(inView('ev-1')).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Jump to latest' }));
    expect(firstVisibleRowId()).toBe('ev-2019');
    const count = Math.ceil(MAX_HEIGHT / WRAPPED_HEIGHT);
    expect(announcer()).toBe(`Events 1 to ${count} of 2,020`);
    rerender(display(2021));
    expect(announcer()).toBe(`Events 1 to ${count} of 2,020`);
  });

  it('End shows the oldest row among wrapped rows', () => {
    const events = makeLog(2000);
    wrapEvery(events, 1);
    renderLog(events);
    fireEvent.keyDown(list(), { key: 'End' });
    expect(inView('ev-0')).toBe(true);
    expect(announcer()).toBe('Events 1997 to 2000 of 2,000');
  });

  it('a row focused by keyboard is in view', () => {
    const events = makeLog(2000);
    wrapEvery(events, 1);
    renderLog(events, { onRowFocus: jest.fn() });
    const first = screen.getAllByTestId('event-row')[0];
    act(() => first.focus());
    fireEvent.keyDown(first, { key: 'End' });
    expect(document.activeElement).toHaveAttribute('data-event-id', 'ev-0');
    expect(inView('ev-0')).toBe(true);
  });
});

// @spec openspec/changes/immersive-mobile-battle/specs/tactical-map-interface/spec.md
describe('reading search results in context', () => {
  it('brings a last-line match toward the middle and lets the reader take over', () => {
    // The first turn-ten move is fully visible at the very bottom.
    const events = makeLog(62);
    const display = (size: number) => (
      <EventLogDisplay
        events={events.slice(0, size)}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
        floating
      />
    );
    const { rerender } = render(display(60));
    expect(inView('ev-55')).toBe(true);
    expect(inView('ev-54')).toBe(false);
    search('T10 Move ATL-7K');
    const center = () =>
      rowTop('ev-55') + heightOf('ev-55') / 2 - scroller().scrollTop;
    expect(center()).toBeCloseTo(MAX_HEIGHT / 2);
    expect(inView('ev-54')).toBe(true);
    expect(inView('ev-56')).toBe(true);
    wrapped.add('ev-56');
    rerender(display(61));
    expect(center()).toBeCloseTo(MAX_HEIGHT / 2);
    scrollLog(340);
    const row = firstVisibleRowId();
    const offset = rowTop(row) - scroller().scrollTop;
    rerender(display(62));
    expect(rowTop(row) - scroller().scrollTop).toBe(offset);
    const position = scroller().scrollTop;
    fireEvent.keyDown(screen.getByLabelText('Search Event Log'), {
      key: 'Escape',
    });
    expect(scroller().scrollTop).toBe(position);
  });

  it('keeps an old match centred when the drawer reopens with its query', () => {
    const events = makeLog(2000);
    wrapEvery(events, 3);
    render(
      <React.StrictMode>
        <EventLogDisplay
          events={events}
          actorLookup={ACTORS}
          maxHeight={MAX_HEIGHT}
          floating
        />
      </React.StrictMode>,
    );
    search('T82 Move ATL-7K');
    const id = 'ev-487';
    const expectContext = () => {
      expect(inView(id)).toBe(true);
      expect(rowTop(id) + heightOf(id) / 2 - scroller().scrollTop).toBeCloseTo(
        MAX_HEIGHT / 2,
      );
    };
    expectContext();
    fireEvent.click(screen.getByTestId('event-log-close'));
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    expect(screen.getByLabelText('Search Event Log')).toHaveValue(
      'T82 Move ATL-7K',
    );
    expectContext();
  });

  it('moves keyboard focus by the minimum distance to reveal the next row', () => {
    renderLog(makeLog(2000), { onRowFocus: jest.fn() });
    const row = screen.getAllByTestId('event-row')[4];
    act(() => row.focus());
    fireEvent.keyDown(row, { key: 'ArrowDown' });
    expect(document.activeElement).toHaveAttribute('data-event-id', 'ev-1994');
    expect(scroller().scrollTop).toBe(6 * ESTIMATED_ROW_HEIGHT - MAX_HEIGHT);
  });
});

describe('appends keep the rows being read in place', () => {
  const BURST = 20; // more than the overscan

  it('respects a manual scroll even when the next append beats its scroll event', () => {
    const events = makeLog(2000 + BURST);
    const { rerender } = renderLog(events.slice(0, 2000));
    scrollLog(700 * ESTIMATED_ROW_HEIGHT);
    // Browsers update scrollTop before dispatching the coalesced scroll event.
    scroller().scrollTop += ESTIMATED_ROW_HEIGHT + 9;
    const reading = firstVisibleRowId();
    const offset = rowTop(reading) - scroller().scrollTop;
    wrapped.add('ev-1299');
    rerender(
      <EventLogDisplay
        events={events}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    fireEvent.scroll(scroller());
    expect(firstVisibleRowId()).toBe(reading);
    expect(rowTop(reading) - scroller().scrollTop).toBe(offset);
    expect(announcer()).toBe('');
  });

  it.each(['PageUp', 'PageDown'])(
    'uses the live scroll position for %s before a scroll event',
    (key) => {
      renderLog(makeLog(2000));
      const live = 700 * ESTIMATED_ROW_HEIGHT;
      scroller().scrollTop = live;
      fireEvent.keyDown(list(), { key });
      const page = MAX_HEIGHT - ESTIMATED_ROW_HEIGHT;
      const target = live + (key === 'PageUp' ? -page : page);
      expect(scroller().scrollTop).toBe(target);
      const start = Math.floor(target / ESTIMATED_ROW_HEIGHT) + 1;
      const end = Math.ceil((target + MAX_HEIGHT) / ESTIMATED_ROW_HEIGHT);
      expect(announcer()).toBe(`Events ${start} to ${end} of 2,000`);
    },
  );

  it('a burst of events leaves the reader on the same row at the same offset', () => {
    const events = makeLog(2000 + BURST);
    const { rerender } = renderLog(events.slice(0, 2000));
    scrollLog(700 * ESTIMATED_ROW_HEIGHT + 10);
    const reading = firstVisibleRowId();
    const offset = rowTop(reading) - scroller().scrollTop;
    rerender(
      <EventLogDisplay
        events={events}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(firstVisibleRowId()).toBe(reading);
    expect(rowTop(reading) - scroller().scrollTop).toBe(offset);
  });

  it('a burst of events keeps keyboard focus on the focused row', () => {
    const events = makeLog(2000 + BURST);
    const props = { onRowFocus: jest.fn() };
    const { rerender } = renderLog(events.slice(0, 2000), props);
    scrollLog(700 * ESTIMATED_ROW_HEIGHT);
    const focusedId = firstVisibleRowId();
    const row = screen
      .getAllByTestId('event-row')
      .find((r) => r.getAttribute('data-event-id') === focusedId);
    act(() => row?.focus());
    rerender(
      <EventLogDisplay
        events={events}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
        {...props}
      />,
    );
    expect(document.activeElement).toHaveAttribute('data-event-id', focusedId);
  });

  it('wrapped rows measured above the reader do not move it', () => {
    const events = makeLog(2000);
    const { rerender } = renderLog(events);
    scrollLog(700 * ESTIMATED_ROW_HEIGHT + 10);
    const reading = firstVisibleRowId();
    const offset = rowTop(reading) - scroller().scrollTop;
    // The overscan rows above the reader re-wrap (say a lookup renamed an
    // actor): they re-measure taller on the next commit.
    const mounted = mountedRowIds();
    mounted.slice(0, mounted.indexOf(reading)).forEach((id) => wrapped.add(id));
    rerender(
      <EventLogDisplay
        events={events}
        actorLookup={{ ...ACTORS, atlas: 'Atlas AS7-D Renamed' }}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(firstVisibleRowId()).toBe(reading);
    expect(rowTop(reading) - scroller().scrollTop).toBe(offset);
  });
});

describe('the scroll position follows a shrinking or replaced log', () => {
  it('PageUp after a rewind from the end moves up', () => {
    const events = makeLog(2000);
    const { rerender } = renderLog(events);
    fireEvent.keyDown(list(), { key: 'End' });
    rerender(
      <EventLogDisplay
        events={events.slice(0, 300)}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(inView('ev-0')).toBe(true);
    fireEvent.keyDown(list(), { key: 'PageUp' });
    expect(announcer()).not.toMatch(/ to 300 of 300$/);
    expect(inView('ev-0')).toBe(false);
  });

  it('a different session opens at its newest event', () => {
    const { rerender } = renderLog(makeLog(2000));
    scrollLog(700 * ESTIMATED_ROW_HEIGHT);
    const other = makeLog(2000).map((event) => ({
      ...event,
      id: `other-${event.id}`,
      gameId: 'other',
    }));
    rerender(
      <EventLogDisplay
        events={other}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(scroller().scrollTop).toBe(0);
    expect(mountedRowIds()[0]).toBe('other-ev-1999');
  });
});

describe('row focus after a key', () => {
  it('a focus target that never mounts does not take focus later', () => {
    const events = makeLog(2000);
    const props = { onRowFocus: jest.fn() };
    const { rerender } = renderLog(events, props);
    const first = screen.getAllByTestId('event-row')[0];
    act(() => first.focus());
    // End on a row, and in the same update the rows stop being focusable.
    act(() => {
      fireEvent.keyDown(first, { key: 'End' });
      rerender(
        <EventLogDisplay
          events={events}
          actorLookup={ACTORS}
          maxHeight={MAX_HEIGHT}
        />,
      );
    });
    const input = screen.getByLabelText('Search Event Log');
    act(() => input.focus());
    rerender(
      <EventLogDisplay
        events={events}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
        {...props}
      />,
    );
    scrollLog(0);
    scrollLog(2000 * ESTIMATED_ROW_HEIGHT);
    expect(document.activeElement).toBe(input);
  });
});

describe('commits per append', () => {
  function countAppendCommits(): number {
    let commits = 0;
    const onRender = (): void => {
      commits += 1;
    };
    const events = makeLog(2001);
    const { rerender } = render(
      <Profiler id="log" onRender={onRender}>
        <EventLogDisplay
          events={events.slice(0, 2000)}
          actorLookup={ACTORS}
          maxHeight={MAX_HEIGHT}
        />
      </Profiler>,
    );
    commits = 0;
    act(() => {
      rerender(
        <Profiler id="log" onRender={onRender}>
          <EventLogDisplay
            events={events}
            actorLookup={ACTORS}
            maxHeight={MAX_HEIGHT}
          />
        </Profiler>,
      );
    });
    return commits;
  }

  it('a one-line event appended to a measured log commits once', () => {
    expect(countAppendCommits()).toBe(1);
  });
});

describe('keys the log leaves alone', () => {
  it.each(['ctrlKey', 'metaKey', 'altKey'])(
    'does not take End with %s held',
    (modifier) => {
      renderLog(makeLog(2000));
      const before = mountedRowIds();
      const notPrevented = fireEvent.keyDown(list(), {
        key: 'End',
        [modifier]: true,
      });
      expect(notPrevented).toBe(true);
      expect(mountedRowIds()).toEqual(before);
    },
  );
});

describe('resizes', () => {
  type ResizeCallback = () => void;
  let resize: ResizeCallback | undefined;
  let size = { width: 300, height: MAX_HEIGHT };
  const descriptors = {
    clientWidth: Object.getOwnPropertyDescriptor(
      Element.prototype,
      'clientWidth',
    ),
    clientHeight: Object.getOwnPropertyDescriptor(
      Element.prototype,
      'clientHeight',
    ),
  };

  beforeEach(() => {
    resize = undefined;
    size = { width: 300, height: MAX_HEIGHT };
    const isScroller = (el: Element): boolean =>
      el.getAttribute('data-testid') === 'event-log-content';
    Object.defineProperty(Element.prototype, 'clientWidth', {
      configurable: true,
      get(this: Element) {
        return isScroller(this) ? size.width : 0;
      },
    });
    Object.defineProperty(Element.prototype, 'clientHeight', {
      configurable: true,
      get(this: Element) {
        return isScroller(this) ? size.height : 0;
      },
    });
    global.ResizeObserver = class {
      constructor(callback: ResizeCallback) {
        resize = callback;
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    } as unknown as typeof ResizeObserver;
  });

  afterEach(() => {
    for (const [key, descriptor] of Object.entries(descriptors)) {
      if (descriptor) Object.defineProperty(Element.prototype, key, descriptor);
    }
    // @ts-expect-error -- jsdom has no ResizeObserver; restore that.
    delete global.ResizeObserver;
  });

  it('the first observation of an unchanged size does not re-render', () => {
    let commits = 0;
    render(
      <Profiler id="log" onRender={() => (commits += 1)}>
        <EventLogDisplay
          events={makeLog(2000)}
          actorLookup={ACTORS}
          maxHeight={MAX_HEIGHT}
        />
      </Profiler>,
    );
    commits = 0;
    act(() => resize?.());
    expect(commits).toBe(0);
  });

  it('a taller viewport mounts more rows', () => {
    renderLog(makeLog(2000));
    act(() => resize?.()); // the observer's first, unchanged observation
    const before = mountedRowIds().length;
    size = { ...size, height: 2 * MAX_HEIGHT };
    act(() => resize?.());
    expect(mountedRowIds().length).toBeGreaterThan(before);
  });
});

describe('search count and announcements', () => {
  it('a match arriving after "No Matches" is counted, not shown as 0 of 1', () => {
    const events = makeLog(2000);
    const { rerender } = renderLog(events);
    search('T999');
    const count = () =>
      screen.getByTestId('event-log-search-count').textContent;
    expect(count()).toBe('No Matches');
    const late = { ...makeLog(2001)[2000], turn: 999 };
    rerender(
      <EventLogDisplay
        events={[...events, late]}
        actorLookup={ACTORS}
        maxHeight={MAX_HEIGHT}
      />,
    );
    expect(count()).toBe('1 Match');
  });

  it('collapsing clears the last position announcement', () => {
    renderLog(makeLog(2000));
    fireEvent.keyDown(list(), { key: 'End' });
    expect(announcer()).not.toBe('');
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    fireEvent.click(screen.getByTestId('event-log-toggle'));
    expect(announcer()).toBe('');
  });
});
