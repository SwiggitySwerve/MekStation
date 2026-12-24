/**
 * Event Log Display Component
 * Shows chronological game events with filtering. Long logs are windowed
 * (only the rows in view are mounted), with keyboard paging and a search
 * box that reaches every row (perf P3, PARITY-PLAN §204 option a).
 */

import React, {
  useState,
  useMemo,
  useCallback,
  useEffect,
  useRef,
} from 'react';

import type {
  IEventLogFilter,
  IGameCreatedPayload,
  IGameEvent,
} from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameEventType } from '@/types/gameplay';
import { SR_ONLY_CLASSES } from '@/utils/accessibility';

import {
  annotateGroupedEvents,
  filterEvents,
  formatEvent,
  type IFormattedEventWithGrouping,
} from './EventLogDisplay.helpers';
import { EventRow } from './EventLogDisplayRow';
import { EventLogDrawer } from './EventLogDrawer';
import drawerStyles from './EventLogDrawer.module.css';
import { EventLogSearchBar } from './EventLogSearchBar';
import { useEventLogPaging } from './useEventLogPaging';
import { useEventLogSearch } from './useEventLogSearch';
import { useEventLogWindow } from './useEventLogWindow';

export interface EventLogDisplayProps {
  /** All game events */
  events: readonly IGameEvent[];
  /** Use the same player-facing narration for both the rows and search. */
  formatRow?: typeof formatEvent;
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
   */
  onRowFocus?: (eventId: string, unitId?: string) => void;
  /** With `onRowFocus`: the units it can show. Other rows are plain text. */
  locatedUnitIds?: ReadonlySet<string>;
  /**
   * Desktop battlefield: an icon-only trigger opening a tall, searchable
   * reading drawer (EventLogDrawer). `maxHeight` then only seeds windowing.
   */
  floating?: boolean;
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
  formatRow = formatEvent,
  onFilterChange: _onFilterChange,
  collapsed = false,
  onCollapsedChange,
  maxHeight = 200,
  actorLookup,
  weaponLookup,
  onRowFocus,
  locatedUnitIds,
  floating = false,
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

  // The floating drawer returns focus here when it closes from inside.
  const toggleRef = useRef<HTMLButtonElement>(null);
  const closeDrawer = useCallback(() => {
    if (onCollapsedChange) onCollapsedChange(true);
    else setLocalCollapsed(true);
  }, [onCollapsedChange]);

  // The floating drawer covers the map it just moved.
  const focusRow = useMemo(
    () =>
      onRowFocus && floating
        ? (eventId: string, unitId?: string) => {
            onRowFocus(eventId, unitId);
            closeDrawer();
          }
        : onRowFocus,
    [onRowFocus, floating, closeDrawer],
  );

  // Filter and format events. We annotate BEFORE reversing so the
  // grouping walk sees events oldest-first, then reverse for display.
  const formattedEvents = useMemo<
    readonly IFormattedEventWithGrouping[]
  >(() => {
    const filtered = filterEvents(events, filter);
    const formatted = filtered.map((e) =>
      formatRow(e, weaponLookup, actorLookup),
    );
    const grouped = annotateGroupedEvents(filtered, formatted);
    return [...grouped].reverse();
  }, [events, filter, formatRow, weaponLookup, actorLookup]);

  // Reinforcements have no side here; their names stay in the text colour.
  const sides = useMemo(() => {
    const opening = events.find((e) => e.type === GameEventType.GameCreated)
      ?.payload as IGameCreatedPayload | undefined;
    return new Map(opening?.units?.map((unit) => [unit.id, unit.side]));
  }, [events]);

  const ids = useMemo(
    () => formattedEvents.map((event) => event.id),
    [formattedEvents],
  );
  const search = useEventLogSearch(formattedEvents, actorLookup);
  const logWindow = useEventLogWindow(ids, maxHeight, ids[search.activeIndex]);
  const {
    announcement,
    clearAnnouncement,
    onListKeyDown,
    announceSearch,
    awayFromLatest,
    jumpToLatest,
  } = useEventLogPaging(ids, logWindow);
  useEffect(() => {
    if (isCollapsed) clearAnnouncement();
  }, [isCollapsed, clearAnnouncement]);

  const onQueryChange = useCallback(
    (query: string) => {
      const { index, count } = search.setQuery(query);
      if (index >= 0) logWindow.scrollToIndex(index, 'center');
      announceSearch(query, count, index >= 0 ? 0 : -1);
    },
    [announceSearch, logWindow, search],
  );
  const onSearchStep = useCallback(
    (direction: 1 | -1) => {
      const index = search.step(direction);
      if (index < 0) return;
      logWindow.scrollToIndex(index, 'center');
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

  const eventCountLabel = `${events.length} ${events.length === 1 ? 'event' : 'events'}`;

  // The windowed list's scroller.
  const scrollerAndRows = (
    <div
      ref={logWindow.scrollRef}
      onScroll={logWindow.onScroll}
      className={`border-border-theme-subtle overflow-y-auto border-t ${LIST_FOCUS_RING_ON_VIEWPORT} ${floating ? drawerStyles.scroller : ''}`}
      // The window anchors the rows being read itself (useEventLogWindow).
      style={{
        maxHeight: floating ? undefined : maxHeight,
        overflowAnchor: 'none',
      }}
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
              const rowClass = floating ? drawerStyles.row : '';
              return (
                <div
                  key={event.id}
                  role="listitem"
                  aria-posinset={index + 1}
                  aria-setsize={rowCount}
                  aria-current={isActiveMatch ? 'true' : undefined}
                  className={
                    isActiveMatch
                      ? `ring-accent bg-surface-raised ring-1 ring-inset ${rowClass}`
                      : rowClass || undefined
                  }
                  data-row-id={event.id}
                  data-row-index={index}
                >
                  <EventRow
                    event={event}
                    highlight={floating ? search.needle : undefined}
                    actorLookup={actorLookup}
                    side={event.unitId ? sides.get(event.unitId) : undefined}
                    onRowFocus={focusRow}
                    located={
                      !locatedUnitIds ||
                      (event.unitId !== undefined &&
                        locatedUnitIds.has(event.unitId))
                    }
                  />
                </div>
              );
            })}
        </div>
      )}
    </div>
  );

  // One search bar and one windowed list, inline or inside the drawer.
  const searchAndList = (
    <>
      <EventLogSearchBar
        query={search.query}
        onQueryChange={onQueryChange}
        matchCount={search.matches.length}
        activePosition={search.activePosition}
        onStep={onSearchStep}
        large={floating}
      />
      {scrollerAndRows}
    </>
  );

  const announcer = !isCollapsed && (
    <div
      role="status"
      className={SR_ONLY_CLASSES}
      data-testid="event-log-announcer"
    >
      {announcement}
    </div>
  );

  if (floating) {
    return (
      <div className={className} data-testid="event-log">
        <button
          ref={toggleRef}
          type="button"
          onClick={toggleCollapse}
          aria-expanded={!isCollapsed}
          aria-haspopup="dialog"
          aria-label="Event log"
          title={`Search battle history (${eventCountLabel} so far)`}
          className="focus-visible:outline-accent hover:bg-surface-raised grid size-11 cursor-pointer place-items-center bg-transparent transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
          data-testid="event-log-toggle"
        >
          <AppIcon name="list" className="size-5" aria-hidden="true" />
        </button>
        {!isCollapsed && (
          <EventLogDrawer
            eventCount={events.length}
            onClose={closeDrawer}
            returnFocusRef={toggleRef}
            onJumpToLatest={awayFromLatest ? jumpToLatest : undefined}
            onClearSearch={search.query ? () => onQueryChange('') : undefined}
          >
            {searchAndList}
            {announcer}
          </EventLogDrawer>
        )}
      </div>
    );
  }

  return (
    <div
      className={`border-border-theme-subtle bg-surface-base shrink-0 border-t ${className}`}
      data-testid="event-log"
    >
      <button
        ref={toggleRef}
        type="button"
        onClick={toggleCollapse}
        aria-expanded={!isCollapsed}
        className="focus-visible:outline-accent bg-surface-base hover:bg-surface-raised flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
        data-testid="event-log-toggle"
      >
        <span
          className="font-medium tabular-nums"
          data-testid="event-log-count"
        >
          Event Log ({events.length})
        </span>
        <AppIcon
          name={isCollapsed ? 'chevron-down' : 'chevron-up'}
          size="inline"
          aria-hidden="true"
        />
      </button>

      {!isCollapsed && <div>{searchAndList}</div>}
      {announcer}
    </div>
  );
});

export default EventLogDisplay;
