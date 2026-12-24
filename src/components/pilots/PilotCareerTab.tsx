/**
 * PilotCareerTab
 *
 * Career-history timeline tab for the Pilot Detail page.
 * Displays filterable event timeline with selected-event details.
 */

import { useState, useCallback } from 'react';

import { EventTimeline, TimelineFilters } from '@/components/audit/timeline';
import { Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { usePilotTimeline } from '@/hooks/audit';
import { IBaseEvent, EventCategory } from '@/types/events';

// =============================================================================
// Types
// =============================================================================

export interface PilotCareerTabProps {
  pilotId: string;
  pilotName: string;
}

// =============================================================================
// Component
// =============================================================================

export function PilotCareerTab({
  pilotId,
  pilotName,
}: PilotCareerTabProps): React.ReactElement {
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState<
    EventCategory | undefined
  >(undefined);
  const [rootEventsOnly, setRootEventsOnly] = useState(false);

  const {
    allEvents,
    isLoading,
    error,
    filters,
    pagination,
    setFilters,
    loadMore,
    refresh,
  } = usePilotTimeline(pilotId, {
    pageSize: 50,
    infiniteScroll: true,
  });

  const handleEventClick = useCallback((event: IBaseEvent) => {
    setSelectedEventId((prev) => (prev === event.id ? null : event.id));
  }, []);

  const handleCategoryChange = useCallback(
    (category: EventCategory | undefined) => {
      setCategoryFilter(category);
      setFilters({ ...filters, category });
    },
    [filters, setFilters],
  );

  const handleRootEventsToggle = useCallback(
    (rootOnly: boolean) => {
      setRootEventsOnly(rootOnly);
      setFilters({ ...filters, rootEventsOnly: rootOnly || undefined });
    },
    [filters, setFilters],
  );

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-text-theme-primary text-lg font-semibold">
            Career History
          </h2>
          <p className="text-text-theme-secondary text-sm">
            Event timeline for {pilotName}
          </p>
        </div>
        <button
          onClick={refresh}
          disabled={isLoading}
          className="bg-surface-raised border-border-theme-subtle hover:border-border-theme rounded-lg border p-2 transition-colors disabled:opacity-50"
          aria-label="Refresh timeline"
        >
          <AppIcon
            name="refresh"
            className={`text-text-theme-secondary h-5 w-5 ${isLoading ? 'animate-spin' : ''}`}
          />
        </button>
      </div>

      {/* Filters */}
      <Card className="p-4">
        <TimelineFilters
          filters={{
            category: categoryFilter,
            rootEventsOnly,
          }}
          onChange={(f) => {
            handleCategoryChange(f.category);
            handleRootEventsToggle(f.rootEventsOnly || false);
          }}
        />
      </Card>

      {/* Error State */}
      {error && (
        <Card className="border-red-500/50 bg-red-500/10">
          <div className="flex items-center gap-3 p-4 text-red-400">
            <AppIcon name="info" />
            <span>{error.message}</span>
          </div>
        </Card>
      )}

      {/* Results Count */}
      <div className="text-text-theme-secondary text-sm">
        {isLoading ? (
          <span className="flex items-center gap-2">
            <AppIcon name="loader" size="inline" className="animate-spin" />
            Loading...
          </span>
        ) : (
          <span>
            <span className="text-text-theme-primary font-medium">
              {pagination.total}
            </span>{' '}
            events
          </span>
        )}
      </div>

      {/* Empty State */}
      {!isLoading && allEvents.length === 0 && (
        <Card className="p-8 text-center">
          <div className="bg-surface-raised/50 mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full">
            <AppIcon
              name="clock"
              size="feature"
              className="text-text-theme-muted"
            />
          </div>
          <h3 className="text-text-theme-primary mb-2 text-lg font-semibold">
            No Events Yet
          </h3>
          <p className="text-text-theme-secondary mx-auto max-w-md text-sm">
            This pilot has no recorded events. Events will appear here as they
            participate in missions and games.
          </p>
        </Card>
      )}

      {/* Timeline */}
      {allEvents.length > 0 && (
        <Card className="overflow-hidden p-0">
          <EventTimeline
            events={allEvents as IBaseEvent[]}
            onEventClick={handleEventClick}
            onLoadMore={loadMore}
            hasMore={pagination.hasMore}
            isLoading={isLoading}
            selectedEventId={selectedEventId || undefined}
            maxHeight="calc(100vh - 400px)"
          />
        </Card>
      )}

      {/* Selected Event Details */}
      {selectedEventId && (
        <Card>
          <h3 className="text-text-theme-primary mb-4 text-lg font-semibold">
            Event Details
          </h3>
          {(() => {
            const event = allEvents.find((e) => e.id === selectedEventId);
            if (!event) return null;
            return (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-4 text-sm">
                  <div>
                    <span className="text-text-theme-muted">ID:</span>{' '}
                    <code className="text-text-theme-secondary">
                      {event.id}
                    </code>
                  </div>
                  <div>
                    <span className="text-text-theme-muted">Sequence:</span>{' '}
                    <span className="text-text-theme-primary font-medium">
                      {event.sequence}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-theme-muted">Category:</span>{' '}
                    <span className="text-text-theme-primary">
                      {event.category}
                    </span>
                  </div>
                  <div>
                    <span className="text-text-theme-muted">Type:</span>{' '}
                    <span className="text-text-theme-primary">
                      {event.type}
                    </span>
                  </div>
                  <div className="col-span-2">
                    <span className="text-text-theme-muted">Timestamp:</span>{' '}
                    <span className="text-text-theme-secondary">
                      {event.timestamp}
                    </span>
                  </div>
                </div>
                {event.causedBy && (
                  <div className="border-border-theme-subtle border-t pt-3">
                    <span className="text-text-theme-muted">Caused by:</span>{' '}
                    <code className="text-cyan-400">
                      {event.causedBy.eventId}
                    </code>{' '}
                    <span className="text-text-theme-muted">
                      ({event.causedBy.relationship})
                    </span>
                  </div>
                )}
                <div className="border-border-theme-subtle border-t pt-3">
                  <span className="text-text-theme-muted mb-2 block">
                    Payload:
                  </span>
                  <pre className="bg-surface-base/50 overflow-x-auto rounded-lg p-3 text-xs">
                    {JSON.stringify(event.payload, null, 2)}
                  </pre>
                </div>
              </div>
            );
          })()}
        </Card>
      )}
    </div>
  );
}
