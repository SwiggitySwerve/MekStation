/**
 * How many rows of a long list to draw. The catalog has about 10,000 units, and
 * drawing a row for each took seconds on every open and every typed letter.
 */

import { useCallback, useLayoutEffect, useState, type RefObject } from 'react';

/** Rows drawn before the list is scrolled, and the step it grows by. */
export const ROW_STEP = 100;

/** Rows are drawn down to this many viewport heights below the scroll offset. */
const VIEWPORTS_DRAWN = 3;

interface IShownRows {
  /** Draw the first `count` rows. */
  readonly count: number;
  /** Height the rows not drawn yet would take, so the scrollbar stays true. */
  readonly restHeight: number;
}

/**
 * The rows to draw of `rows` inside the scroll container `list`. More are drawn
 * as the list scrolls towards the last one; new `rows` start over.
 */
export function useShownRows(
  list: RefObject<HTMLElement | null>,
  table: RefObject<HTMLElement | null>,
  rows: readonly unknown[],
): IShownRows {
  const [shown, setShown] = useState({ rows, count: ROW_STEP, rowHeight: 0 });
  const count = Math.min(
    rows.length,
    shown.rows === rows ? shown.count : ROW_STEP,
  );

  const measure = useCallback(() => {
    if (!list.current || !table.current || count === 0) return;
    const rowHeight = table.current.offsetHeight / count;
    const { scrollTop, clientHeight } = list.current;
    const reach = scrollTop + VIEWPORTS_DRAWN * clientHeight;
    const needed = rowHeight > 0 ? Math.ceil(reach / rowHeight) : 0;
    const next =
      needed > count ? Math.ceil(needed / ROW_STEP) * ROW_STEP : count;
    setShown((prev) =>
      prev.rows === rows && prev.count === next && prev.rowHeight === rowHeight
        ? prev
        : { rows, count: next, rowHeight },
    );
  }, [list, table, rows, count]);

  useLayoutEffect(() => {
    if (count === rows.length) return;
    measure();
    const listEl = list.current;
    listEl?.addEventListener('scroll', measure, { passive: true });
    return () => listEl?.removeEventListener('scroll', measure);
  }, [list, measure, count, rows]);

  return { count, restHeight: (rows.length - count) * shown.rowHeight };
}
