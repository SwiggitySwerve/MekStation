/**
 * Keyboard paging and position announcements for the windowed event log
 * (perf P3, PARITY-PLAN §204 option a).
 *
 * On the focused list: PageUp/PageDown scroll a page, Home/End jump to the
 * newest/oldest event, ArrowUp/ArrowDown scroll a row. On a focused row
 * (rows are focusable when the log has a row-focus handler) the same keys
 * move focus between rows, mounting the target first.
 *
 * Announcements go to a polite status region and change only on these user
 * actions and on search, never on a new event, so what a screen reader says
 * when events arrive is unchanged.
 *
 * It also owns returning to the newest event: `awayFromLatest` is true once
 * the newest row has left the viewport, and `jumpToLatest` scrolls back to
 * it, announces the rows then in view and keeps focus on the list.
 */
import { useCallback, useEffect, useState } from 'react';

import type { EventLogRowRange, EventLogWindow } from './useEventLogWindow';

import { searchCountLabel } from './EventLogSearchBar';

const LIST_SCROLL_KEYS = {
  PageUp: 'pageUp',
  PageDown: 'pageDown',
  Home: 'home',
  End: 'end',
  ArrowUp: 'rowUp',
  ArrowDown: 'rowDown',
} as const;

type PagingKey = keyof typeof LIST_SCROLL_KEYS;

function isPagingKey(key: string): key is PagingKey {
  return Object.hasOwn(LIST_SCROLL_KEYS, key);
}

/** "Events 41 to 46 of 2,000". */
export function rangeAnnouncement(
  visible: EventLogRowRange,
  rowCount: number,
): string {
  if (visible.end <= visible.start) return '';
  return `Events ${visible.start + 1} to ${visible.end} of ${rowCount.toLocaleString('en-US')}`;
}

/** The row index a key moves focus to from row `index`. */
function targetRow(
  key: PagingKey,
  index: number,
  rowCount: number,
  pageRows: number,
): number {
  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return rowCount - 1;
    case 'PageUp':
      return Math.max(0, index - pageRows);
    case 'PageDown':
      return Math.min(rowCount - 1, index + pageRows);
    case 'ArrowUp':
      return Math.max(0, index - 1);
    case 'ArrowDown':
      return Math.min(rowCount - 1, index + 1);
  }
}

/** The row index of the list item holding `target`, if target is a row. */
function focusedRowIndex(
  target: EventTarget,
  list: HTMLElement,
): number | undefined {
  if (!(target instanceof HTMLElement) || target === list) return undefined;
  const item = target.closest<HTMLElement>('[data-row-index]');
  if (!item || item.parentElement !== list) return undefined;
  return Number(item.dataset.rowIndex);
}

export interface EventLogPaging {
  readonly announcement: string;
  /** Clears the last announcement (the log collapsed). */
  readonly clearAnnouncement: () => void;
  readonly onListKeyDown: (event: React.KeyboardEvent<HTMLElement>) => void;
  /** Announces a search result: the active match's position, or no matches. */
  readonly announceSearch: (
    query: string,
    matchCount: number,
    activePosition: number,
  ) => void;
  /** The newest event (row 0) is scrolled out of view. */
  readonly awayFromLatest: boolean;
  /** Scrolls to the newest event and moves focus to the list. */
  readonly jumpToLatest: () => void;
}

export function useEventLogPaging(
  ids: readonly string[],
  logWindow: EventLogWindow,
): EventLogPaging {
  const [announcement, setAnnouncement] = useState('');
  const [pendingFocusId, setPendingFocusId] = useState<string | null>(null);
  const { listRef, scrollTo, scrollToIndex, visible } = logWindow;

  // Focus a row on the commit that scrolled it into the window. One try: a
  // target that did not mount (or is no longer focusable) is dropped, so it
  // cannot take focus later when it scrolls back into the window.
  useEffect(() => {
    if (pendingFocusId === null) return;
    const list = listRef.current;
    const item = Array.from(list?.children ?? []).find(
      (child) => (child as HTMLElement).dataset.rowId === pendingFocusId,
    );
    item
      ?.querySelector<HTMLElement>('[tabindex="0"]')
      ?.focus({ preventScroll: true });
    setPendingFocusId(null);
  }, [pendingFocusId, listRef]);

  const announceRange = useCallback(
    (rows: EventLogRowRange) => {
      setAnnouncement(rangeAnnouncement(rows, ids.length));
    },
    [ids.length],
  );

  const onListKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement>) => {
      const list = listRef.current;
      if (!list || !isPagingKey(event.key) || ids.length === 0) return;
      // Ctrl/Meta/Alt with these keys are browser and OS shortcuts.
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      event.preventDefault();
      const fromRow = focusedRowIndex(event.target, list);
      if (fromRow === undefined) {
        scrollTo(LIST_SCROLL_KEYS[event.key], announceRange);
        return;
      }
      const pageRows = Math.max(1, visible.end - visible.start - 1);
      const to = targetRow(event.key, fromRow, ids.length, pageRows);
      scrollToIndex(to, 'nearest');
      setPendingFocusId(ids[to]);
      setAnnouncement(
        `Event ${to + 1} of ${ids.length.toLocaleString('en-US')}`,
      );
    },
    [ids, listRef, scrollTo, scrollToIndex, visible, announceRange],
  );

  const announceSearch = useCallback(
    (query: string, matchCount: number, activePosition: number) => {
      const label = searchCountLabel(query, matchCount, activePosition);
      setAnnouncement(label && matchCount > 0 ? `Match ${label}` : label);
    },
    [],
  );

  const clearAnnouncement = useCallback(() => setAnnouncement(''), []);

  const jumpToLatest = useCallback(() => {
    scrollTo('home', announceRange);
    // The action that called this unmounts once the newest row is in view.
    listRef.current?.focus({ preventScroll: true });
  }, [announceRange, listRef, scrollTo]);

  return {
    announcement,
    clearAnnouncement,
    onListKeyDown,
    announceSearch,
    awayFromLatest: ids.length > 0 && visible.start > 0,
    jumpToLatest,
  };
}
