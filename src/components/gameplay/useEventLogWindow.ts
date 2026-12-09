/**
 * Windowing for the event log (perf P3, PARITY-PLAN §204 option a).
 *
 * Mounts only the rows in view plus an overscan; the rows above and below
 * the window become padding on the list so the scroll height and the
 * scrollbar stay those of the whole log. Rows are keyed and measured by
 * event id, not by index: the log is newest-first, so every append shifts
 * every index, and an index key (react-window's) would redraw every mounted
 * row per append and mis-assign every cached height.
 *
 * Logs at or under {@link FULL_RENDER_MAX_ROWS} mount every row, so short
 * games keep the whole log in the DOM (browser find-in-page included).
 */
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

/** Rows at or under this count all stay mounted. */
export const FULL_RENDER_MAX_ROWS = 100;
/** Height assumed for a row that has not been measured: one text-sm line + py-1. */
export const ESTIMATED_ROW_HEIGHT = 28;
/** Rows mounted beyond each edge of the viewport. */
export const OVERSCAN_ROWS = 8;

export interface EventLogRowRange {
  /** First mounted row (inclusive). */
  readonly start: number;
  /** One past the last mounted row. */
  readonly end: number;
}

export type EventLogScrollTarget =
  | 'home'
  | 'end'
  | 'pageUp'
  | 'pageDown'
  | 'rowUp'
  | 'rowDown';

export interface EventLogWindow {
  /** Callback ref for the scroll container (it remounts on each expand). */
  readonly scrollRef: (element: HTMLDivElement | null) => void;
  /** Ref for the element whose children are the mounted row items. */
  readonly listRef: React.RefObject<HTMLDivElement | null>;
  readonly onScroll: () => void;
  /** Mounted rows. */
  readonly range: EventLogRowRange;
  /** Rows fully or partly inside the viewport (for position announcements). */
  readonly visible: EventLogRowRange;
  readonly padTop: number;
  readonly padBottom: number;
  /** Scrolls so row `index` is in view (no-op when already fully visible). */
  readonly scrollToIndex: (index: number) => void;
  /** Scrolls by a page or a row, or to an end; returns the rows then in view. */
  readonly scrollTo: (target: EventLogScrollTarget) => EventLogRowRange;
}

function firstRowEndingAfter(tops: readonly number[], y: number): number {
  // tops has rowCount + 1 entries; row i spans [tops[i], tops[i + 1]).
  let lo = 0;
  let hi = tops.length - 2;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tops[mid + 1] > y) hi = mid;
    else lo = mid + 1;
  }
  return Math.max(0, lo);
}

function visibleRows(
  tops: readonly number[],
  scrollTop: number,
  viewport: number,
): EventLogRowRange {
  const rowCount = tops.length - 1;
  if (rowCount <= 0) return { start: 0, end: 0 };
  const start = firstRowEndingAfter(tops, scrollTop);
  const last = firstRowEndingAfter(tops, scrollTop + Math.max(viewport, 1) - 1);
  return { start, end: Math.min(rowCount, last + 1) };
}

export function useEventLogWindow(
  ids: readonly string[],
  maxHeight: number,
): EventLogWindow {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const scrollRef = useCallback((element: HTMLDivElement | null) => {
    setScroller(element);
    // A freshly mounted container starts at its own scroll offset.
    setScrollTop(element?.scrollTop ?? 0);
  }, []);
  const listRef = useRef<HTMLDivElement | null>(null);
  // Measured row heights by event id; an immutable map so offsets re-derive
  // only when a measurement changes.
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
  const lastWidth = useRef(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(maxHeight);
  const windowed = ids.length > FULL_RENDER_MAX_ROWS;

  const tops = useMemo(() => {
    const out = new Array<number>(ids.length + 1);
    out[0] = 0;
    for (let i = 0; i < ids.length; i++) {
      out[i + 1] = out[i] + (heights.get(ids[i]) ?? ESTIMATED_ROW_HEIGHT);
    }
    return out;
  }, [ids, heights]);

  const visible = useMemo(
    () => visibleRows(tops, scrollTop, viewport),
    [tops, scrollTop, viewport],
  );
  const range = useMemo<EventLogRowRange>(
    () =>
      windowed
        ? {
            start: Math.max(0, visible.start - OVERSCAN_ROWS),
            end: Math.min(ids.length, visible.end + OVERSCAN_ROWS),
          }
        : { start: 0, end: ids.length },
    [windowed, visible, ids.length],
  );
  const total = tops[ids.length];
  const padTop = tops[range.start];
  const padBottom = total - tops[range.end];

  // Measure the mounted rows whenever they or their content change; a
  // changed height re-derives the offsets once (heights settle in one pass).
  useLayoutEffect(() => {
    if (scroller && scroller.clientHeight > 0) {
      setViewport(scroller.clientHeight);
    }
    const list = listRef.current;
    if (!windowed || !list) return;
    let next: Map<string, number> | undefined;
    for (const child of Array.from(list.children)) {
      const id = (child as HTMLElement).dataset.rowId;
      const height = (child as HTMLElement).offsetHeight;
      if (id && height > 0 && heights.get(id) !== height) {
        next ??= new Map(heights);
        next.set(id, height);
      }
    }
    if (next) setHeights(next);
  }, [scroller, windowed, ids, range.start, range.end, heights]);

  // A width change re-wraps row text: re-measure.
  useEffect(() => {
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      const width = scroller.clientWidth;
      if (width === lastWidth.current) return;
      lastWidth.current = width;
      setHeights(new Map());
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scroller]);

  const onScroll = useCallback(() => {
    if (scroller) setScrollTop(scroller.scrollTop);
  }, [scroller]);

  const applyScrollTop = useCallback(
    (next: number): EventLogRowRange => {
      const height = scroller?.clientHeight || viewport;
      const clamped = Math.max(0, Math.min(next, total - height));
      if (scroller) scroller.scrollTop = clamped;
      // Set state directly too: the window must follow even where no
      // scroll event fires (programmatic scroll in tests, no-op scrolls).
      setScrollTop(clamped);
      return visibleRows(tops, clamped, height);
    },
    [scroller, tops, total, viewport],
  );

  const scrollToIndex = useCallback(
    (index: number) => {
      if (index < 0 || index >= ids.length) return;
      const current = scroller?.scrollTop ?? scrollTop;
      const height = scroller?.clientHeight || viewport;
      const top = tops[index];
      const bottom = tops[index + 1];
      if (top >= current && bottom <= current + height) return;
      applyScrollTop(top - (height - (bottom - top)) / 2);
    },
    [applyScrollTop, ids.length, scroller, scrollTop, tops, viewport],
  );

  const scrollTo = useCallback(
    (target: EventLogScrollTarget): EventLogRowRange => {
      const current = scroller?.scrollTop ?? scrollTop;
      const page = Math.max(
        ESTIMATED_ROW_HEIGHT,
        (scroller?.clientHeight || viewport) - ESTIMATED_ROW_HEIGHT,
      );
      switch (target) {
        case 'home':
          return applyScrollTop(0);
        case 'end':
          return applyScrollTop(total);
        case 'pageUp':
          return applyScrollTop(current - page);
        case 'pageDown':
          return applyScrollTop(current + page);
        case 'rowUp':
          return applyScrollTop(current - ESTIMATED_ROW_HEIGHT);
        case 'rowDown':
          return applyScrollTop(current + ESTIMATED_ROW_HEIGHT);
      }
    },
    [applyScrollTop, scroller, scrollTop, total, viewport],
  );

  return {
    scrollRef,
    listRef,
    onScroll,
    range,
    visible,
    padTop,
    padBottom,
    scrollToIndex,
    scrollTo,
  };
}
