/**
 * Event Log Display Component
 * Shows chronological game events with filtering. Long logs are windowed
 * (only the rows in view are mounted), with keyboard paging and a search
 * box that reaches every row (perf P3, PARITY-PLAN §204 option a).
 *
 * @spec openspec/changes/add-gameplay-ui/specs/gameplay-ui/spec.md
 */

import React, { useState, useMemo, useCallback, useEffect } from 'react';

import type { IEventLogFilter, IGameEvent } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { SR_ONLY_CLASSES } from '@/utils/accessibility';

import {
  annotateGroupedEvents,
  filterEvents,
  formatEvent,
  type IFormattedEventWithGrouping,
} from './EventLogDisplay.helpers';
import { EventRow } from './EventLogDisplayRow';
import { EventLogSearchBar } from './EventLogSearchBar';
import { useEventLogPaging } from './useEventLogPaging';
import { useEventLogSearch } from './useEventLogSearch';
import { useEventLogWindow } from './useEventLogWindow';

export interface EventLogDisplayProps {
  /** All game events */
  events: readonly IGameEvent[];
  /** Current filter settings */
  filter?: IEventLogFilter;
  /** Callback when filter changes */
  onFilterChange?: (filter: IEventLogFilter) => void;
  /** Is log collapsed? */
  collapsed?: boolean;
  /** Callback when collapse state changes */
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Maximum height in pixels (for scrolling) */
  maxHeight?: number;
  /**
   * Per `add-interactive-combat-core-ui` § 11.3: map of unit id →
   * short designation (e.g., "ATL-7K") so each event row can render
   * the acting unit's designation inline instead of an opaque id.
   * Optional — when omitted rows fall back to the raw unit id, and
   * events without a unit id render only phase + summary.
   */
  actorLookup?: Record<string, string>;
  /**
   * Per `add-attack-phase-ui` task 8.1: map of weapon id → display
   * name so AttackResolved rows can read "Medium Laser HIT ..." rather
   * than rely on the raw `weaponId`. Missing entries fall back to the
   * raw id so the row never blanks.
   */
  weaponLookup?: Record<string, string>;
  /**
   * Called when the player clicks an event row to focus the map on the
   * relevant unit or hex.
   *
   * @param eventId - stable id of the clicked event
   * @param unitId  - unit id from the event payload, if present
   *
   * @spec openspec/changes/add-tactical-map-lenses-feed-replay/specs/tactical-map-interface/spec.md
   *   "Feed row focuses event participants" scenario
   */
  onRowFocus?: (eventId: string, unitId?: string) => void;
  /** Optional className for styling */
  className?: string;
}

// The list takes keyboard focus, but it is as tall as the whole log, so its
// ring would sit thousands of pixels outside the view: ring the viewport.
const LIST_FOCUS_RING_ON_VIEWPORT =
  '[&:has(>[role=list]:focus)]:ring-2 [&:has(>[role=list]:focus)]:ring-accent [&:has(>[role=list]:focus)]:ring-inset';

// One shared empty filter: a fresh `{}` default per render would re-filter
// and re-format every event on every parent render (perf P2).
const NO_FILTER: IEventLogFilter = {};

/**
 * Event log display with filtering and collapse. Memoized so a parent
 * render with unchanged props (a map hover) skips the whole log (perf P2).
 */
export const EventLogDisplay = React.memo(function EventLogDisplay({
  events,
  filter = NO_FILTER,
  onFilterChange: _onFilterChange,
  collapsed = false,
  onCollapsedChange,
  maxHeight = 200,
  actorLookup,
  weaponLookup,
  onRowFocus,
  className = '',
}: EventLogDisplayProps): React.ReactElement {
  const [localCollapsed, setLocalCollapsed] = useState(collapsed);
  const isCollapsed = onCollapsedChange ? collapsed : localCollapsed;

  const toggleCollapse = useCallback(() => {
    if (onCollapsedChange) {
      onCollapsedChange(!isCollapsed);
    } else {
      setLocalCollapsed(!isCollapsed);
    }
  }, [isCollapsed, onCollapsedChange]);

  // Filter and format events. We annotate BEFORE reversing so the
  // grouping walk sees events oldest-first, then reverse for display.
  const formattedEvents = useMemo<
    readonly IFormattedEventWithGrouping[]
  >(() => {
    const filtered = filterEvents(events, filter);
    const formatted = filtered.map((e) =>
      formatEvent(e, weaponLookup, actorLookup),
    );
    const grouped = annotateGroupedEvents(filtered, formatted);
    return [...grouped].reverse();
  }, [events, filter, weaponLookup, actorLookup]);

  const ids = useMemo(
    () => formattedEvents.map((event) => event.id),
    [formattedEvents],
  );
  const logWindow = useEventLogWindow(ids, maxHeight);
  const search = useEventLogSearch(formattedEvents, actorLookup);
  const { announcement, clearAnnouncement, onListKeyDown, announceSearch } =
    useEventLogPaging(ids, logWindow);
  // A collapsed log reopens at the newest event: drop the old position.
  useEffect(() => {
    if (isCollapsed) clearAnnouncement();
  }, [isCollapsed, clearAnnouncement]);

  const onQueryChange = useCallback(
    (query: string) => {
      const { index, count } = search.setQuery(query);
      if (index >= 0) logWindow.scrollToIndex(index);
      announceSearch(query, count, index >= 0 ? 0 : -1);
    },
    [announceSearch, logWindow, search],
  );
  const onSearchStep = useCallback(
    (direction: 1 | -1) => {
      const index = search.step(direction);
      if (index < 0) return;
      logWindow.scrollToIndex(index);
      announceSearch(
        search.query,
        search.matches.length,
        search.matches.indexOf(index),
      );
    },
    [announceSearch, logWindow, search],
  );

  const { range, padTop, padBottom } = logWindow;
  const rowCount = formattedEvents.length;

  return (
    <div
      className={`border-border-theme-subtle bg-surface-base border-t ${className}`}
      data-testid="event-log"
    >
      <button
        type="button"
        onClick={toggleCollapse}
        className="bg-surface-base hover:bg-surface-base flex w-full items-center justify-between px-4 py-2 transition-colors"
        data-testid="event-log-toggle"
      >
        <span className="text-sm font-medium" data-testid="event-log-count">
          Event Log ({events.length})
        </span>
        <AppIcon
          name={isCollapsed ? 'chevron-down' : 'chevron-up'}
          size="inline"
          aria-hidden="true"
        />
      </button>

      {!isCollapsed && (
        <EventLogSearchBar
          query={search.query}
          onQueryChange={onQueryChange}
          matchCount={search.matches.length}
          activePosition={search.activePosition}
          onStep={onSearchStep}
        />
      )}

      {!isCollapsed && (
        <div
          ref={logWindow.scrollRef}
          onScroll={logWindow.onScroll}
          className={`border-border-theme-subtle overflow-y-auto border-t ${LIST_FOCUS_RING_ON_VIEWPORT}`}
          // The window anchors the rows being read itself (useEventLogWindow).
          style={{ maxHeight, overflowAnchor: 'none' }}
          data-testid="event-log-content"
        >
          {formattedEvents.length === 0 ? (
            <div
              className="text-text-theme-muted p-4 text-center text-sm"
              data-testid="event-log-empty"
            >
              No events yet
            </div>
          ) : (
            <div
              ref={logWindow.listRef}
              role="list"
              aria-label="Event Log"
              tabIndex={0}
              onKeyDown={onListKeyDown}
              className="focus:outline-none"
              style={{ paddingTop: padTop, paddingBottom: padBottom }}
              data-testid="event-log-list"
            >
              {formattedEvents
                .slice(range.start, range.end)
                .map((event, offset) => {
                  const index = range.start + offset;
                  const isActiveMatch = index === search.activeIndex;
                  return (
                    <div
                      key={event.id}
                      role="listitem"
                      aria-posinset={index + 1}
                      aria-setsize={rowCount}
                      aria-current={isActiveMatch ? 'true' : undefined}
                      className={
                        isActiveMatch
                          ? 'ring-accent bg-surface-raised ring-1 ring-inset'
                          : undefined
                      }
                      data-row-id={event.id}
                      data-row-index={index}
                    >
                      <EventRow
                        event={event}
                        actorLookup={actorLookup}
                        onRowFocus={onRowFocus}
                      />
                    </div>
                  );
                })}
            </div>
          )}
        </div>
      )}

      {!isCollapsed && (
        <div
          role="status"
          className={SR_ONLY_CLASSES}
          data-testid="event-log-announcer"
        >
          {announcement}
        </div>
      )}
    </div>
  );
});

export default EventLogDisplay;
