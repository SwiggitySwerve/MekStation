/**
 * PilotCareerTab
 *
 * Career History timeline tab for the Pilot Detail page.
 * Displays filterable event timeline with selected-event details.
 */

import { useState, useCallback } from 'react';

import {
  formatAuditEventType,
  formatAuditTimestamp,
} from '@/components/audit/auditEventFormatters';
import { EventTimeline, TimelineFilters } from '@/components/audit/timeline';
import {
  Card,
  CardSection,
  Disclosure,
  EmptyState,
  IconButton,
  LoadingState,
  Notice,
  StatList,
  StatRow,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { usePilotTimeline } from '@/hooks/audit';
import { IBaseEvent, EventCategory } from '@/types/events';

// =============================================================================
// Types
// =============================================================================

export interface PilotCareerTabProps {
  pilotId: string;
}

// =============================================================================
// Component
// =============================================================================

export function PilotCareerTab({
  pilotId,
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

  const isFiltered = !!categoryFilter || rootEventsOnly;
  const selectedEvent = allEvents.find((e) => e.id === selectedEventId);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        {isLoading && allEvents.length === 0 ? (
          <LoadingState />
        ) : (
          <div className="text-text-theme-secondary text-sm">
            <span className="text-text-theme-primary font-medium">
              {pagination.total}
            </span>{' '}
            events
          </div>
        )}
        <IconButton
          icon="refresh"
          label="Refresh timeline"
          onClick={refresh}
          disabled={isLoading}
          className={isLoading ? '[&>svg]:animate-spin' : ''}
        />
      </div>

      {/* Nothing to filter while there are no events at all. */}
      {(allEvents.length > 0 || isFiltered) && (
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
      )}

      {/* Error State */}
      <Notice>{error?.message}</Notice>

      {/* Empty State */}
      {!isLoading && allEvents.length === 0 && (
        <EmptyState
          icon={<AppIcon name="clock" size="feature" />}
          title={isFiltered ? 'No Matching Events' : 'No Events Yet'}
          message={
            isFiltered
              ? 'Choose another category, or show all events.'
              : 'This pilot has no recorded events. Events will appear here as they participate in missions and games.'
          }
        />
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

      {selectedEvent && (
        <Card>
          <CardSection title="Event Details">
            <StatList>
              <StatRow
                label="Type"
                value={formatAuditEventType(selectedEvent.type)}
                mono={false}
              />
              <StatRow
                label="Category"
                value={formatAuditEventType(selectedEvent.category)}
                mono={false}
              />
              <StatRow
                label="When"
                value={formatAuditTimestamp(selectedEvent.timestamp)}
                mono={false}
              />
            </StatList>
            <Disclosure title="Raw Data" className="mt-3">
              <pre className="bg-surface-base/50 overflow-x-auto rounded-lg p-3 text-xs">
                {JSON.stringify(selectedEvent.payload, null, 2)}
              </pre>
            </Disclosure>
          </CardSection>
        </Card>
      )}
    </div>
  );
}
