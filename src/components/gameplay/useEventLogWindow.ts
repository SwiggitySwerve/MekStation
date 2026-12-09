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
 * The scroll position is held as content, not pixels: the top, the end, a
 * row and an offset into it, or a row to centre. Appends (which insert above
 * every row), re-measured rows and a shorter log then re-derive the pixel
 * offset, so the rows being read stay where they are. The browser's own
 * scroll anchoring is off on the scroller; this replaces it.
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

/** Where the log is scrolled to, as content. */
type ScrollAnchor =
  | { readonly kind: 'top' }
  | { readonly kind: 'end' }
  /** The viewport's top edge is `offset` px below the top of row `id`. */
  | { readonly kind: 'row'; readonly id: string; readonly offset: number }
  /** Row `id` is centred in the viewport (a search match, a focused row). */
  | { readonly kind: 'center'; readonly id: string };

const TOP: ScrollAnchor = { kind: 'top' };
const END: ScrollAnchor = { kind: 'end' };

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

/** The anchor that holds the content now at pixel offset `y`. */
function anchorAt(
  ids: readonly string[],
  tops: readonly number[],
  y: number,
): ScrollAnchor {
  if (y <= 0 || ids.length === 0) return TOP;
  const index = firstRowEndingAfter(tops, y);
  return { kind: 'row', id: ids[index], offset: y - tops[index] };
}

export function useEventLogWindow(
  ids: readonly string[],
  maxHeight: number,
): EventLogWindow {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<ScrollAnchor>(TOP);
  const scrollRef = useCallback((element: HTMLDivElement | null) => {
    setScroller(element);
    // A freshly mounted container starts at the newest event.
    setAnchor(TOP);
  }, []);
  const listRef = useRef<HTMLDivElement | null>(null);
  // Heights by event id of the measured rows that differ from the estimate;
  // an immutable map so offsets re-derive only when a measurement changes.
  const [heights, setHeights] = useState<ReadonlyMap<string, number>>(
    () => new Map(),
  );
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
  const total = tops[ids.length];
  const maxScroll = Math.max(0, total - viewport);

  const anchorIndex =
    anchor.kind === 'row' || anchor.kind === 'center'
      ? ids.indexOf(anchor.id)
      : -1;
  // The anchored row left the log (a rewind past it, another session, a
  // filter that drops it): reopen at the newest event and drop the old
  // measurements.
  if ((anchor.kind === 'row' || anchor.kind === 'center') && anchorIndex < 0) {
    setAnchor(TOP);
    setHeights(new Map());
  }

  let anchoredTop = 0;
  if (anchor.kind === 'end') {
    anchoredTop = maxScroll;
  } else if (anchor.kind === 'row' && anchorIndex >= 0) {
    anchoredTop = tops[anchorIndex] + anchor.offset;
  } else if (anchor.kind === 'center' && anchorIndex >= 0) {
    const rowHeight = tops[anchorIndex + 1] - tops[anchorIndex];
    anchoredTop = tops[anchorIndex] - (viewport - rowHeight) / 2;
  }
  const scrollTop = Math.max(0, Math.min(anchoredTop, maxScroll));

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
  const padTop = tops[range.start];
  const padBottom = total - tops[range.end];

  // The pixel offset last written to (or read from) the scroller, so the
  // scroll event a programmatic scroll fires is not taken for the user's.
  const appliedTop = useRef(0);

  // Before paint: move the scroller to the anchored offset, then measure the
  // mounted rows. A changed height re-derives the offsets (and the anchored
  // offset) on a second pass; heights settle in one pass.
  useLayoutEffect(() => {
    if (!scroller) return;
    if (scroller.clientHeight > 0 && scroller.clientHeight !== viewport) {
      setViewport(scroller.clientHeight);
    }
    if (Math.abs(scroller.scrollTop - scrollTop) >= 1) {
      scroller.scrollTop = scrollTop;
    }
    appliedTop.current = scrollTop;
    const list = listRef.current;
    if (!list) return;
    let next: Map<string, number> | undefined;
    for (const child of Array.from(list.children) as HTMLElement[]) {
      const id = child.dataset.rowId;
      const height = child.offsetHeight;
      if (!id || height <= 0) continue;
      if ((heights.get(id) ?? ESTIMATED_ROW_HEIGHT) === height) continue;
      next ??= new Map(heights);
      if (height === ESTIMATED_ROW_HEIGHT) next.delete(id);
      else next.set(id, height);
    }
    if (next) setHeights(next);
  }, [scroller, scrollTop, viewport, ids, range.start, range.end, heights]);

  // A width change re-wraps row text: re-measure. A height change (the
  // feed slot resized) changes how many rows are in view.
  useEffect(() => {
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    let width = scroller.clientWidth;
    let height = scroller.clientHeight;
    const observer = new ResizeObserver(() => {
      if (scroller.clientHeight !== height) {
        height = scroller.clientHeight;
        if (height > 0) setViewport(height);
      }
      if (scroller.clientWidth === width) return;
      width = scroller.clientWidth;
      setHeights(new Map());
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scroller]);

  const onScroll = useCallback(() => {
    if (!scroller) return;
    const y = scroller.scrollTop;
    if (Math.abs(y - appliedTop.current) < 1) return;
    appliedTop.current = y;
    setAnchor(anchorAt(ids, tops, y));
  }, [ids, scroller, tops]);

  const scrollToY = useCallback(
    (y: number): EventLogRowRange => {
      const clamped = Math.max(0, Math.min(y, maxScroll));
      setAnchor(anchorAt(ids, tops, clamped));
      return visibleRows(tops, clamped, viewport);
    },
    [ids, maxScroll, tops, viewport],
  );

  const scrollToIndex = useCallback(
    (index: number) => {
      if (index < 0 || index >= ids.length) return;
      if (tops[index] >= scrollTop && tops[index + 1] <= scrollTop + viewport) {
        return;
      }
      setAnchor({ kind: 'center', id: ids[index] });
    },
    [ids, scrollTop, tops, viewport],
  );

  const scrollTo = useCallback(
    (target: EventLogScrollTarget): EventLogRowRange => {
      const page = Math.max(
        ESTIMATED_ROW_HEIGHT,
        viewport - ESTIMATED_ROW_HEIGHT,
      );
      switch (target) {
        case 'home':
          setAnchor(TOP);
          return visibleRows(tops, 0, viewport);
        case 'end':
          setAnchor(END);
          return visibleRows(tops, maxScroll, viewport);
        case 'pageUp':
          return scrollToY(scrollTop - page);
        case 'pageDown':
          return scrollToY(scrollTop + page);
        case 'rowUp':
          return scrollToY(scrollTop - ESTIMATED_ROW_HEIGHT);
        case 'rowDown':
          return scrollToY(scrollTop + ESTIMATED_ROW_HEIGHT);
      }
    },
    [maxScroll, scrollToY, scrollTop, tops, viewport],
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
