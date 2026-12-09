import React, { useId } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import {
  FOCUS_RING_INSET_CLASSES,
  SR_ONLY_CLASSES,
} from '@/utils/accessibility';

export interface EventLogSearchBarProps {
  readonly query: string;
  readonly onQueryChange: (query: string) => void;
  readonly matchCount: number;
  /** Position of the active match in the matches, or -1. */
  readonly activePosition: number;
  readonly onStep: (direction: 1 | -1) => void;
}

/**
 * "3 of 12"; "12 Matches" when none is active yet (matches arrived after
 * "No Matches", or the active one left the log); "No Matches"; or nothing
 * while the query is empty.
 */
export function searchCountLabel(
  query: string,
  matchCount: number,
  activePosition: number,
): string {
  if (!query.trim()) return '';
  if (matchCount === 0) return 'No Matches';
  if (activePosition < 0) {
    return matchCount === 1 ? '1 Match' : `${matchCount} Matches`;
  }
  return `${activePosition + 1} of ${matchCount}`;
}

const STEP_BUTTON_CLASSES = `text-text-theme-muted hover:text-text-theme-primary rounded p-1 disabled:opacity-40 ${FOCUS_RING_INSET_CLASSES}`;

/**
 * Search box for the event log: finds rows across the whole (filtered) log,
 * including rows the windowed list has not mounted. Enter steps to the next
 * match, Shift+Enter to the previous, Escape clears.
 */
export function EventLogSearchBar({
  query,
  onQueryChange,
  matchCount,
  activePosition,
  onStep,
}: EventLogSearchBarProps): React.ReactElement {
  const inputId = useId();
  const countId = useId();
  const count = searchCountLabel(query, matchCount, activePosition);
  const noMatches = matchCount === 0;

  return (
    <div
      className="border-border-theme-subtle flex items-center gap-1 border-t px-2 py-1"
      data-testid="event-log-search-bar"
    >
      <label htmlFor={inputId} className={SR_ONLY_CLASSES}>
        Search Event Log
      </label>
      <input
        id={inputId}
        type="search"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            onStep(e.shiftKey ? -1 : 1);
          } else if (e.key === 'Escape' && query) {
            e.preventDefault();
            onQueryChange('');
          }
        }}
        placeholder="Search Events"
        aria-describedby={countId}
        className={`border-border-theme-subtle bg-surface-raised text-text-theme-primary min-w-0 flex-1 rounded border px-2 py-0.5 text-xs ${FOCUS_RING_INSET_CLASSES}`}
        data-testid="event-log-search"
      />
      <span
        id={countId}
        className="text-text-theme-muted min-w-[4.5rem] text-right text-xs tabular-nums"
        data-testid="event-log-search-count"
      >
        {count}
      </span>
      <button
        type="button"
        onClick={() => onStep(-1)}
        disabled={noMatches}
        aria-label="Previous Match"
        title="Previous Match"
        className={STEP_BUTTON_CLASSES}
        data-testid="event-log-search-prev"
      >
        <AppIcon name="chevron-up" size="inline" aria-hidden="true" />
      </button>
      <button
        type="button"
        onClick={() => onStep(1)}
        disabled={noMatches}
        aria-label="Next Match"
        title="Next Match"
        className={STEP_BUTTON_CLASSES}
        data-testid="event-log-search-next"
      >
        <AppIcon name="chevron-down" size="inline" aria-hidden="true" />
      </button>
    </div>
  );
}
