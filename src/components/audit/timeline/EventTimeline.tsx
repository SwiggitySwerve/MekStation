/**
 * EventTimeline Component
 * Virtualized list of timeline events with infinite scroll support.
 */

import React, { useRef, useEffect, useMemo } from 'react';

import { formatAuditDay } from '@/components/audit/auditEventFormatters';
import { AppIcon } from '@/components/ui/AppIcon';
import { LogHeading } from '@/components/ui/Log';
import { KindSign } from '@/components/ui/LogKind';
import { campaignDateOf } from '@/hooks/audit/useEventTimeline';
import { IBaseEvent } from '@/types/events';

import { EventTimelineItem } from './EventTimelineItem';

// =============================================================================
// Types
// =============================================================================

export interface EventTimelineProps {
  /** Array of events to display */
  events: readonly IBaseEvent[];
  /**
   * Every event there is, loaded and shown or not, for causes and what
   * followed. The listed events when absent.
   */
  history?: readonly IBaseEvent[];
  /** Buttons for the open event */
  eventActions?: (event: IBaseEvent) => React.ReactNode;
  /** Click handler for individual events */
  onEventClick?: (event: IBaseEvent) => void;
  /** Callback when user scrolls near the bottom (for infinite scroll) */
  onLoadMore?: () => void;
  /** Whether there are more events to load */
  hasMore?: boolean;
  /** Whether currently loading more events */
  isLoading?: boolean;
  /** Currently selected event ID */
  selectedEventId?: string;
  /** Custom class name */
  className?: string;
  /** Maximum height of the timeline container */
  maxHeight?: string;
}

/** The campaign day of an event, or the day it was written. */
const dayOf = (event: IBaseEvent): string =>
  formatAuditDay(campaignDateOf(event) ?? event.timestamp);

// =============================================================================
// Component
// =============================================================================

export function EventTimeline({
  events,
  history = events,
  eventActions,
  onEventClick,
  onLoadMore,
  hasMore = false,
  isLoading = false,
  selectedEventId,
  className = '',
  maxHeight = '600px',
}: EventTimelineProps): React.ReactElement {
  const containerRef = useRef<HTMLDivElement>(null);
  const sentinelRef = useRef<HTMLDivElement>(null);
  const byId = useMemo(
    () => new Map(history.map((event) => [event.id, event])),
    [history],
  );

  // Set up intersection observer for infinite scroll
  useEffect(() => {
    if (!onLoadMore || !hasMore || isLoading) return;

    const sentinel = sentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const [entry] = entries;
        if (entry.isIntersecting && hasMore && !isLoading) {
          onLoadMore();
        }
      },
      {
        root: containerRef.current,
        rootMargin: '100px', // Trigger 100px before reaching the end
        threshold: 0,
      },
    );

    observer.observe(sentinel);

    return () => {
      observer.disconnect();
    };
  }, [onLoadMore, hasMore, isLoading]);

  return (
    <div
      ref={containerRef}
      className={`border-border-theme-subtle scrollbar-thumb-border-theme relative scrollbar-thin scrollbar-track-transparent overflow-x-hidden overflow-y-auto rounded-lg border ${className}`}
      style={{ maxHeight }}
    >
      <div className="p-1" role="list" aria-label="Events">
        {events.map((event, index) => {
          const day = dayOf(event);
          const isNewDay = !index || day !== dayOf(events[index - 1]);
          return (
            <div key={event.id} role="listitem">
              {isNewDay && (
                <LogHeading>
                  <KindSign kind="date" /> {day}
                </LogHeading>
              )}
              <EventTimelineItem
                event={event}
                cause={event.causedBy && byId.get(event.causedBy.eventId)}
                history={history}
                actions={selectedEventId === event.id && eventActions?.(event)}
                onClick={onEventClick ? () => onEventClick(event) : undefined}
                isSelected={selectedEventId === event.id}
              />
            </div>
          );
        })}

        {isLoading && (
          <div className="text-text-theme-secondary flex items-center justify-center gap-2 py-3 text-sm">
            <AppIcon name="loader" size="inline" className="animate-spin" />
            Loading more events...
          </div>
        )}

        {/* Sentinel element for intersection observer */}
        {hasMore && !isLoading && (
          <div ref={sentinelRef} className="h-1" aria-hidden="true" />
        )}
      </div>
    </div>
  );
}
