/**
 * Search across the whole event log (perf P3, PARITY-PLAN §204 option a).
 *
 * The windowed log mounts only the rows in view, so browser find-in-page
 * no longer reaches old events. This searches every row the current filter
 * keeps, mounted or not, over exactly what a row shows (turn, phase, actor,
 * text), and tracks the active match by event id so an append does not
 * move it.
 */
import { useCallback, useMemo, useState } from 'react';

import type { IFormattedEventWithGrouping } from './EventLogDisplay.helpers';

import { getPhaseLabel } from './EventLogDisplay.helpers';
import { rowActor } from './EventLogDisplayRow';

/** The text one row shows, in reading order. */
export function eventRowSearchText(
  event: IFormattedEventWithGrouping,
  actorLookup?: Record<string, string>,
): string {
  return [
    `T${event.turn}`,
    getPhaseLabel(event.phase),
    rowActor({ event, actorLookup }),
    event.transferPrefix,
    event.text,
  ]
    .filter((part) => part)
    .join(' ');
}

/** Row indexes whose shown text contains `needle` (already lower-cased). */
function matchingRows(
  rows: readonly IFormattedEventWithGrouping[],
  needle: string,
  actorLookup?: Record<string, string>,
): readonly number[] {
  if (!needle) return [];
  const out: number[] = [];
  rows.forEach((row, index) => {
    if (eventRowSearchText(row, actorLookup).toLowerCase().includes(needle)) {
      out.push(index);
    }
  });
  return out;
}

export interface EventLogSearch {
  readonly query: string;
  /** Sets the query; returns its first (newest) match's row index (or -1) and the match count. */
  readonly setQuery: (query: string) => {
    readonly index: number;
    readonly count: number;
  };
  /** Row indexes (display order) whose text contains the query. */
  readonly matches: readonly number[];
  /** Position of the active match in `matches`, or -1. */
  readonly activePosition: number;
  /** Row index of the active match, or -1. */
  readonly activeIndex: number;
  /** Moves to the next (`1`) or previous (`-1`) match, wrapping; returns its row index. */
  readonly step: (direction: 1 | -1) => number;
}

export function useEventLogSearch(
  rows: readonly IFormattedEventWithGrouping[],
  actorLookup?: Record<string, string>,
): EventLogSearch {
  const [query, setQueryState] = useState('');
  const [activeId, setActiveId] = useState<string | null>(null);
  const needle = query.trim().toLowerCase();

  const matches = useMemo(
    () => matchingRows(rows, needle, actorLookup),
    [rows, actorLookup, needle],
  );

  const activePosition = useMemo(
    () =>
      activeId === null
        ? -1
        : matches.findIndex((index) => rows[index].id === activeId),
    [activeId, matches, rows],
  );

  const setQuery = useCallback(
    (next: string): { index: number; count: number } => {
      setQueryState(next);
      // A new query starts at its first (newest) match.
      const found = matchingRows(rows, next.trim().toLowerCase(), actorLookup);
      const index = found.length > 0 ? found[0] : -1;
      setActiveId(index < 0 ? null : rows[index].id);
      return { index, count: found.length };
    },
    [rows, actorLookup],
  );

  const step = useCallback(
    (direction: 1 | -1): number => {
      if (matches.length === 0) return -1;
      const nextPosition =
        activePosition < 0
          ? direction === 1
            ? 0
            : matches.length - 1
          : (activePosition + direction + matches.length) % matches.length;
      const index = matches[nextPosition];
      setActiveId(rows[index].id);
      return index;
    },
    [activePosition, matches, rows],
  );

  return {
    query,
    setQuery,
    matches,
    activePosition,
    activeIndex: activePosition < 0 ? -1 : matches[activePosition],
    step,
  };
}
