/**
 * Windowing for the event log.
 *
 * Mounts only the rows in view plus an overscan; the rows above and below
 * the window become padding on the list so the scroll height and the
 * scrollbar stay those of the whole log. Rows are keyed and measured by
 * event id, not by index: the log is newest-first, so every append shifts
 * every index, and an index key would redraw every mounted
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
  /** Search reveals context. Keyboard focus scrolls only as far as necessary. */
  readonly scrollToIndex: (index: number, align: 'center' | 'nearest') => void;
  /** Reports the range once the destination rows have been measured. */
  readonly scrollTo: (
    target: EventLogScrollTarget,
    onSettled: (rows: EventLogRowRange) => void,
  ) => void;
}

/** Where the log is scrolled to, as content. */
type ScrollAnchor =
  | { readonly kind: 'top' }
  | { readonly kind: 'end' }
  /** The viewport's top edge is `offset` px below the top of row `id`. */
  | { readonly kind: 'row'; readonly id: string; readonly offset: number }
  /** Keep context around a search match or a newly focused row at the lower edge. */
  | { readonly kind: 'center' | 'bottom'; readonly id: string };

const TOP: ScrollAnchor = { kind: 'top' };

/** Centre the match unless that splits both neighbors and one would fit whole.
 * Prefer the following entry. The scroll bounds handle the ends of the log. */
function spaceAboveMatch(
  tops: readonly number[],
  index: number,
  spare: number,
): number {
  const half = spare / 2;
  if (index === 0 || index === tops.length - 2) return half;
  const before = tops[index] - tops[index - 1];
  const after = tops[index + 2] - tops[index + 1];
  if (Math.min(before, after) <= half) return half;
  if (after <= spare) return 0;
  return before <= spare ? before : half;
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
  activeMatchId?: string,
): EventLogWindow {
  const [scroller, setScroller] = useState<HTMLDivElement | null>(null);
  const [anchor, setAnchor] = useState<ScrollAnchor>(TOP);
  // A browser can update scrollTop a frame before delivering the scroll event.
  // The position still refers to the rows from the previous commit.
  const appliedTop = useRef(0);
  const previousRows = useRef<{
    ids: readonly string[];
    tops: readonly number[];
    width: number | undefined;
  } | null>(null);
  const pendingRange = useRef<((rows: EventLogRowRange) => void) | null>(null);
  const scrollRef = useCallback((element: HTMLDivElement | null) => {
    pendingRange.current = null;
    previousRows.current = null;
    appliedTop.current = 0;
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

  const anchorIndex = 'id' in anchor ? ids.indexOf(anchor.id) : -1;
  // The anchored row left the log (a rewind past it, another session, a
  // filter that drops it): reopen at the newest event and drop the old
  // measurements.
  if ('id' in anchor && anchorIndex < 0) {
    setAnchor(TOP);
    setHeights(new Map());
  }

  let anchoredTop = 0;
  if (anchor.kind === 'end') {
    anchoredTop = maxScroll;
  } else if (anchor.kind === 'row' && anchorIndex >= 0) {
    anchoredTop = tops[anchorIndex] + anchor.offset;
  } else if (anchorIndex >= 0) {
    const rowHeight = tops[anchorIndex + 1] - tops[anchorIndex];
    const space = Math.max(0, viewport - rowHeight);
    const above =
      anchor.kind === 'center'
        ? spaceAboveMatch(tops, anchorIndex, space)
        : space;
    anchoredTop = tops[anchorIndex] - above;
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

  // A resize or shorter log can clamp the browser position at the end.
  // That is a layout change, not the reader moving to a different row.
  const readScroll = useCallback(() => {
    const previous = previousRows.current;
    if (!previous || !scroller) return false;
    const live = scroller.scrollTop;
    if (Math.abs(live - appliedTop.current) < 1) return false;
    const limit = scroller.scrollHeight - scroller.clientHeight;
    if (
      scroller.clientHeight > 0 &&
      appliedTop.current > limit &&
      Math.abs(live - limit) < 1
    )
      return false;
    appliedTop.current = live;
    pendingRange.current = null;
    setAnchor(anchorAt(previous.ids, previous.tops, live));
    return true;
  }, [scroller]);

  // Before paint: move the scroller to the anchored offset, then measure the
  // mounted rows. A changed height re-derives the offsets (and the anchored
  // offset) on a second pass; heights settle in one pass.
  useLayoutEffect(() => {
    if (!scroller) return;
    if (readScroll()) return;
    // Start a reopened drawer at its retained search result. Do this after
    // the scroller ref has settled, including React's Strict Mode reattach.
    // A new event must never pull a reader back to an old search result.
    if (!previousRows.current && activeMatchId) {
      setAnchor({ kind: 'center', id: activeMatchId });
    }
    const list = listRef.current;
    previousRows.current = { ids, tops, width: list?.clientWidth };
    const resized =
      scroller.clientHeight > 0 && scroller.clientHeight !== viewport;
    if (resized) {
      setViewport(scroller.clientHeight);
    }
    if (Math.abs(scroller.scrollTop - scrollTop) >= 1) {
      scroller.scrollTop = scrollTop;
    }
    appliedTop.current = scroller.scrollTop;
    if (!list) return;
    let next: Map<string, number> | undefined;
    for (const child of Array.from(list.children) as HTMLElement[]) {
      const id = child.dataset.rowId;
      // offsetHeight rounds every row. Fractional line heights then add up
      // to missing pixels when paging to an older event.
      const height = child.getBoundingClientRect().height;
      if (!id || height <= 0) continue;
      if ((heights.get(id) ?? ESTIMATED_ROW_HEIGHT) === height) continue;
      next ??= new Map(heights);
      if (height === ESTIMATED_ROW_HEIGHT) next.delete(id);
      else next.set(id, height);
    }
    if (next) setHeights(next);
    // New rows can wrap to several lines. A jump must announce the
    // measured range only once, and never announce later appends.
    if (!next && !resized && pendingRange.current) {
      const notify = pendingRange.current;
      pendingRange.current = null;
      notify(visible);
    }
  }, [
    scroller,
    activeMatchId,
    readScroll,
    tops,
    anchor,
    scrollTop,
    viewport,
    ids,
    range.start,
    range.end,
    heights,
    visible,
  ]);

  // A width change re-wraps row text: re-measure. A height change (the
  // feed slot resized) changes how many rows are in view.
  useEffect(() => {
    if (!scroller || typeof ResizeObserver === 'undefined') return;
    let width = previousRows.current?.width;
    let height = scroller.clientHeight;
    const observer = new ResizeObserver(() => {
      if (scroller.clientHeight !== height) {
        height = scroller.clientHeight;
        if (height > 0) setViewport(height);
      }
      // The scroll rim adds padding after the dialog opens. That narrows
      // the list without changing the scroller's padding-inclusive width.
      const nextWidth = listRef.current?.clientWidth;
      if (nextWidth === width) return;
      width = nextWidth;
      setHeights(new Map());
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [scroller]);

  const scrollToIndex = useCallback<EventLogWindow['scrollToIndex']>(
    (index, align) => {
      if (index < 0 || index >= ids.length) return;
      const live = scroller?.scrollTop ?? scrollTop;
      if (
        align === 'nearest' &&
        tops[index] >= live &&
        tops[index + 1] <= live + viewport
      )
        return;
      // This explicit command supersedes any scroll event still in flight.
      appliedTop.current = live;
      pendingRange.current = null;
      const id = ids[index];
      if (align === 'center') setAnchor({ kind: 'center', id });
      else if (tops[index] < live) setAnchor({ kind: 'row', id, offset: 0 });
      else setAnchor({ kind: 'bottom', id });
    },
    [ids, scroller, scrollTop, tops, viewport],
  );

  const scrollTo = useCallback<EventLogWindow['scrollTo']>(
    (target, onSettled) => {
      const live = scroller?.scrollTop ?? scrollTop;
      appliedTop.current = live;
      pendingRange.current = onSettled;
      // Even if we were already at this end, commit a fresh anchor so
      // the layout pass can confirm the visible range.
      if (target === 'home' || target === 'end') {
        setAnchor({ kind: target === 'home' ? 'top' : 'end' });
        return;
      }
      const page = Math.max(
        ESTIMATED_ROW_HEIGHT,
        viewport - ESTIMATED_ROW_HEIGHT,
      );
      let y = live + (target === 'pageUp' ? -page : page);
      if (target === 'rowUp' || target === 'rowDown') {
        // Look just across a rounded scroll position for the adjacent edge.
        // A row taller than the viewport must still be readable in steps.
        const down = target === 'rowDown';
        const row = firstRowEndingAfter(tops, live + (down ? 1 : -1));
        y = down
          ? Math.min(tops[row + 1], live + viewport)
          : Math.max(tops[row], live - viewport);
      }
      setAnchor({
        ...anchorAt(ids, tops, Math.max(0, Math.min(y, maxScroll))),
      });
    },
    [ids, maxScroll, scroller, scrollTop, tops, viewport],
  );

  return {
    scrollRef,
    listRef,
    onScroll: readScroll,
    range,
    visible,
    padTop,
    padBottom,
    scrollToIndex,
    scrollTo,
  };
}
