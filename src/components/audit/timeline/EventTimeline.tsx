/**
 * EventTimeline Component
 * Virtualized list of timeline events with infinite scroll support.
 */

import React, { useRef, useEffect } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { IBaseEvent } from '@/types/events';

import { EventTimelineItem } from './EventTimelineItem';

// =============================================================================
// Types
// =============================================================================

export interface EventTimelineProps {
  /** Array of events to display */
  events: readonly IBaseEvent[];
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

// =============================================================================
// Component
// =============================================================================

export function EventTimeline({
  events,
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

  // Empty state
  if (events.length === 0 && !isLoading) {
    return (
      <div
        className={`bg-surface-base/30 border-border-theme-subtle rounded-xl border ${className}`}
      >
        <div className="flex flex-col items-center px-6 py-10 text-center">
          <AppIcon
            name="clock"
            size="feature"
            className="text-text-theme-muted mb-2"
          />
          <h3 className="text-text-theme-primary font-medium">
            No events found
          </h3>
          <p className="text-text-theme-muted max-w-xs text-sm">
            Try adjusting your filters or check back later for new events.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={`bg-surface-base/30 border-border-theme-subtle scrollbar-thumb-border-theme relative scrollbar-thin scrollbar-track-transparent overflow-x-hidden overflow-y-auto rounded-xl border ${className} `}
      style={{ maxHeight }}
    >
      <div className="p-1">
        {events.map((event) => (
          <EventTimelineItem
            key={event.id}
            event={event}
            onClick={onEventClick ? () => onEventClick(event) : undefined}
            isSelected={selectedEventId === event.id}
          />
        ))}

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

        {/* End of list indicator */}
        {!hasMore && events.length > 0 && !isLoading && (
          <p className="text-text-theme-muted py-2 text-center text-xs">
            End of timeline
          </p>
        )}
      </div>
    </div>
  );
}
