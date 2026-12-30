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

import type { IReplayLogRow } from '@/components/gameplay/battleLog/replayLogRows';
import type { IGameEvent } from '@/types/gameplay';
import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import { replayLog } from '@/components/gameplay/battleLog/replayLogRows';
import { withRewindRow } from '@/components/gameplay/battleLog/rewindLogRow';
import { roundLabel } from '@/components/gameplay/battleLog/roundLabel';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogHeading } from '@/components/ui/Log';
import { revealedWeaponNames } from '@/lib/battle-session/battleWeaponNames';
import { SR_ONLY_CLASSES } from '@/utils/accessibility';

import { useBattleViewer } from './battleSidesContext';
import { drawerRow, EventRow, initiativeForViewer } from './EventLogDisplayRow';
import { EventLogDrawer } from './EventLogDrawer';
import drawerStyles from './EventLogDrawer.module.css';
import { EventLogSearchBar } from './EventLogSearchBar';
import { useEventLogPaging } from './useEventLogPaging';
import { useEventLogSearch } from './useEventLogSearch';
import { useEventLogWindow } from './useEventLogWindow';

export interface EventLogDisplayProps {
  /** All game events */
  events: readonly IGameEvent[];
  /** Is log collapsed? */
  collapsed?: boolean;
  /** Callback when collapse state changes */
  onCollapsedChange?: (collapsed: boolean) => void;
  /** Maximum height in pixels (for scrolling) */
  maxHeight?: number;
  /** Names for units that are not in the battle's opening. */
  actorLookup?: Record<string, string>;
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
  /** Where the game master of a shared battle last went back to. */
  wentBackTo?: IWentBackTo | null;
  /** Optional className for styling */
  className?: string;
}

// The list takes keyboard focus, but it is as tall as the whole log, so its
// ring would sit thousands of pixels outside the view: ring the viewport.
const LIST_FOCUS_RING_ON_VIEWPORT =
  '[&:has(>[role=list]:focus)]:ring-2 [&:has(>[role=list]:focus)]:ring-tactical-text-strong [&:has(>[role=list]:focus)]:ring-inset';

const NO_ROWS: readonly IReplayLogRow[] = [];

/**
 * Event log display with filtering and collapse. Memoized so a parent
 * render with unchanged props (a map hover) skips the whole log (perf P2).
 */
export const EventLogDisplay = React.memo(function EventLogDisplay({
  events,
  collapsed = false,
  onCollapsedChange,
  maxHeight = 200,
  actorLookup,
  onRowFocus,
  locatedUnitIds,
  floating = false,
  wentBackTo,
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

  const viewer = useBattleViewer();
  // The replay's rows, newest first. A closed log builds none.
  const rows = useMemo(() => {
    if (isCollapsed) return NO_ROWS;
    const played = replayLog(
      events,
      actorLookup,
      revealedWeaponNames(events),
    ).flatMap((turn) => turn.rows);
    const history = (
      wentBackTo ? withRewindRow(played, events, wentBackTo) : played
    ).toReversed();
    if (!floating && !viewer) return history;
    return history.map((row) => {
      const event = events[row.index];
      return initiativeForViewer(
        floating ? drawerRow(row, event) : row,
        event,
        viewer,
      );
    });
  }, [events, actorLookup, isCollapsed, wentBackTo, floating, viewer]);

  const ids = useMemo(() => rows.map((row) => row.id), [rows]);
  const search = useEventLogSearch(rows);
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
  const rowCount = rows.length;
  // The heading over the list names the turn at the top of the view.
  const topTurn = rows[logWindow.visible.start]?.turn;

  const eventCountLabel = `${events.length} ${events.length === 1 ? 'event' : 'events'}`;

  // The windowed list's scroller.
  const scrollerAndRows = (
    <div
      ref={logWindow.scrollRef}
      onScroll={logWindow.onScroll}
      className={`border-edge-box overflow-y-auto border-t ${LIST_FOCUS_RING_ON_VIEWPORT} ${floating ? drawerStyles.scroller : ''}`}
      // The window anchors the rows being read itself (useEventLogWindow).
      style={{
        maxHeight: floating ? undefined : maxHeight,
        overflowAnchor: 'none',
      }}
      data-testid="event-log-content"
    >
      {rowCount === 0 ? (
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
          {rows.slice(range.start, range.end).map((row, offset) => {
            const index = range.start + offset;
            const isActiveMatch = index === search.activeIndex;
            return (
              <div
                key={row.id}
                role="listitem"
                aria-posinset={index + 1}
                aria-setsize={rowCount}
                aria-current={isActiveMatch ? 'true' : undefined}
                className={
                  isActiveMatch
                    ? 'ring-tactical-text-strong bg-transparent ring-1 ring-inset'
                    : undefined
                }
                data-row-id={row.id}
                data-row-index={index}
              >
                {index > 0 && rows[index - 1].turn !== row.turn && (
                  <LogHeading>{roundLabel(row.turn)}</LogHeading>
                )}
                <EventRow
                  row={row}
                  highlight={search.needle || undefined}
                  onRowFocus={focusRow}
                  located={
                    !locatedUnitIds ||
                    (row.actor?.id !== undefined &&
                      locatedUnitIds.has(row.actor.id))
                  }
                />
              </div>
            );
          })}
        </div>
      )}
    </div>
  );

  const searchBar = (
    <EventLogSearchBar
      query={search.query}
      onQueryChange={onQueryChange}
      matchCount={search.matches.length}
      activePosition={search.activePosition}
      onStep={onSearchStep}
      large={floating}
    />
  );
  const turn = topTurn !== undefined && (
    <LogHeading data-testid="event-log-turn">{roundLabel(topTurn)}</LogHeading>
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
          className="focus-visible:outline-tactical-text-strong hover:bg-tactical-text/10 grid size-11 cursor-pointer place-items-center bg-transparent transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
          data-testid="event-log-toggle"
        >
          <AppIcon name="inbox" className="size-5" aria-hidden="true" />
        </button>
        {!isCollapsed && (
          <EventLogDrawer
            searchBar={searchBar}
            turn={turn}
            eventCount={events.length}
            entryCount={rowCount}
            onClose={closeDrawer}
            returnFocusRef={toggleRef}
            onJumpToLatest={awayFromLatest ? jumpToLatest : undefined}
            onClearSearch={search.query ? () => onQueryChange('') : undefined}
          >
            {scrollerAndRows}
            {announcer}
          </EventLogDrawer>
        )}
      </div>
    );
  }

  return (
    <div
      className={`border-edge-box shrink-0 border-t bg-transparent ${className}`}
      data-testid="event-log"
    >
      <button
        ref={toggleRef}
        type="button"
        onClick={toggleCollapse}
        aria-expanded={!isCollapsed}
        className="focus-visible:outline-tactical-text-strong hover:bg-tactical-text/10 flex min-h-11 w-full items-center justify-between gap-2 bg-transparent px-4 py-2 text-sm transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2"
        data-testid="event-log-toggle"
      >
        <span
          className="font-normal tabular-nums"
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

      {!isCollapsed && (
        <div>
          {searchBar}
          {turn}
          {scrollerAndRows}
        </div>
      )}
      {announcer}
    </div>
  );
});
