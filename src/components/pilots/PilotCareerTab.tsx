/**
 * PilotCareerTab
 *
 * Career-history timeline tab for the Pilot Detail page.
 * Displays filterable event timeline with selected-event details.
 */

import { useCallback, useState } from 'react';

import { EventTimeline, TimelineFilters } from '@/components/audit/timeline';
import { EmptyState, IconButton, Notice } from '@/components/ui';
import { usePilotTimeline } from '@/hooks/audit';
import { getEventStore } from '@/lib/events/EventStoreService';
import { IBaseEvent } from '@/types/events';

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
  const [selectedEventId, setSelectedEventId] = useState<string>();
  const {
    allEvents,
    isLoading,
    error,
    filters,
    pagination,
    setFilters,
    loadMore,
    refresh,
  } = usePilotTimeline(pilotId, { pageSize: 50, infiniteScroll: true });
  // The store does not notify, so every render reads it again.
  const everything = getEventStore()
    .getAllEvents()
    .filter((event) => event.context.pilotId === pilotId);

  const handleEventClick = useCallback((event: IBaseEvent) => {
    setSelectedEventId((shown) => (shown === event.id ? undefined : event.id));
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-text-theme-primary text-lg font-semibold">
            Career History
          </h2>
          <p className="text-text-theme-secondary text-sm">
            Event timeline for {pilotName}
          </p>
        </div>
        <IconButton icon="refresh" label="Refresh timeline" onClick={refresh} />
      </div>

      {error && <Notice>{error.message}</Notice>}
      {everything.length === 0 ? (
        <EmptyState
          title="No Events Yet"
          message="Missions and games this pilot takes part in show up here."
        />
      ) : (
        <>
          <TimelineFilters
            filters={filters}
            onChange={setFilters}
            events={everything}
          />
          <p className="text-text-theme-secondary text-sm" role="status">
            {pagination.total} {pagination.total === 1 ? 'event' : 'events'}
          </p>
          <EventTimeline
            events={allEvents}
            onEventClick={handleEventClick}
            onLoadMore={loadMore}
            hasMore={pagination.hasMore}
            isLoading={isLoading}
            selectedEventId={selectedEventId}
            maxHeight="calc(100vh - 400px)"
          />
        </>
      )}
    </div>
  );
}
