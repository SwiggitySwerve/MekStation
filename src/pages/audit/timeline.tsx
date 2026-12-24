/**
 * Audit Timeline Page
 * Standalone event timeline browser for viewing all events.
 */

import Link from 'next/link';
import { useState, useCallback, useMemo } from 'react';

import { QueryBuilder, ExportButton } from '@/components/audit/query';
import {
  EventTimeline,
  TimelineFilters,
  TimelineSearch,
  TimelineCampaignDates,
  TimelineDatePicker,
} from '@/components/audit/timeline';
import { PageLayout, Card } from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { useEventTimeline } from '@/hooks/audit';
import { useCampaignEventStore } from '@/hooks/audit/useCampaignEventStore';
import { IBaseEvent, EventCategory } from '@/types/events';

// =============================================================================
// Main Page Component
// =============================================================================

export default function AuditTimelinePage(): React.ReactElement {
  // Local state for UI
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [showAdvancedQuery, setShowAdvancedQuery] = useState(false);

  const { eventStore, campaignToday, hasNoCampaign, reload } =
    useCampaignEventStore();
  // What can be filtered on: the categories and types that have events.
  const { categories, eventTypes, hasCausedEvents } = useMemo(() => {
    const events = eventStore.getAllEvents();
    return {
      categories: new Set(events.map((event) => event.category)),
      eventTypes: new Map(events.map((e) => [e.type, e.category])),
      hasCausedEvents: events.some((event) => event.causedBy),
    };
  }, [eventStore]);

  // Use the event timeline hook
  const {
    allEvents,
    isLoading,
    error,
    filters,
    pagination,
    setFilters,
    loadMore,
    readMatches,
    reset,
  } = useEventTimeline({
    eventStore,
    pageSize: 50,
    infiniteScroll: true,
  });

  // Handlers
  const handleEventClick = useCallback((event: IBaseEvent) => {
    setSelectedEventId((prev) => (prev === event.id ? null : event.id));
  }, []);

  const handleSearchChange = useCallback(
    (searchQuery: string) => {
      setFilters({ ...filters, searchQuery: searchQuery || undefined });
    },
    [filters, setFilters],
  );

  const handleTimeRangeChange = useCallback(
    (timeRange: { from: string; to: string } | undefined) => {
      setFilters({ ...filters, timeRange });
    },
    [filters, setFilters],
  );

  const handleTimelineFiltersChange = useCallback(
    (f: { category?: EventCategory; rootEventsOnly?: boolean }) => {
      // Single merged update. This used to be two sequential setFilters
      // calls (category, then rootEventsOnly) that each spread the same
      // stale `filters` closure — the second call reverted the first, so
      // a category filter could never stick (e2e triage RC18).
      setFilters({
        ...filters,
        category: f.category,
        rootEventsOnly: f.rootEventsOnly || undefined,
      });
    },
    [filters, setFilters],
  );

  return (
    <PageLayout
      title="Event Timeline"
      subtitle="Browse and search all events"
      maxWidth="wide"
      headerContent={
        <div className="flex items-center gap-3">
          <ExportButton
            count={pagination.total}
            readEvents={readMatches}
            filename="event-timeline"
          />
          <button
            onClick={reload}
            disabled={isLoading}
            className="bg-surface-raised border-border-theme-subtle hover:border-border-theme rounded-lg border p-2 transition-colors disabled:opacity-50"
            aria-label="Refresh timeline"
          >
            <AppIcon
              name="refresh"
              className={`text-text-theme-secondary ${isLoading ? 'animate-spin' : ''}`}
            />
          </button>
        </div>
      }
    >
      {hasNoCampaign && (
        <p className="text-text-theme-secondary mb-4">
          No campaign is open, so no campaign history is shown.{' '}
          <Link href="/gameplay/campaigns" className="text-accent underline">
            Open Campaigns
          </Link>
        </p>
      )}

      {/* Filters Section */}
      <Card className="mb-6">
        <div className="space-y-4">
          {/* Primary Filters Row */}
          <div className="flex flex-wrap items-start gap-4">
            <div className="min-w-[200px] flex-1">
              <TimelineSearch
                value={filters.searchQuery || ''}
                onChange={handleSearchChange}
                placeholder="Search events..."
              />
            </div>
            {campaignToday ? (
              <TimelineCampaignDates
                dates={filters.campaignDates}
                today={campaignToday}
                onChange={(campaignDates) =>
                  setFilters({ ...filters, campaignDates })
                }
              />
            ) : (
              <TimelineDatePicker
                timeRange={filters.timeRange}
                onChange={handleTimeRangeChange}
              />
            )}
            <button
              onClick={() => setShowAdvancedQuery(!showAdvancedQuery)}
              className={`rounded-lg border px-3 py-2 transition-colors ${
                showAdvancedQuery
                  ? 'bg-accent/20 border-accent text-accent'
                  : 'bg-surface-raised border-border-theme-subtle text-text-theme-secondary hover:border-border-theme'
              }`}
            >
              <span className="flex items-center gap-2">
                <AppIcon name="filter" size="inline" />
                Advanced
              </span>
            </button>
          </div>

          {/* Category Filters */}
          <TimelineFilters
            filters={{
              category: filters.category,
              rootEventsOnly: filters.rootEventsOnly,
            }}
            onChange={handleTimelineFiltersChange}
            categories={categories}
            hasCausedEvents={hasCausedEvents}
          />

          {/* Advanced Query Builder */}
          {showAdvancedQuery && (
            <div className="border-border-theme-subtle border-t pt-4">
              <QueryBuilder
                filters={{
                  category: filters.category,
                  types: filters.types,
                  context: filters.context,
                  timeRange: filters.timeRange,
                  rootEventsOnly: filters.rootEventsOnly,
                  sequenceRange: filters.sequenceRange,
                }}
                eventTypes={eventTypes}
                onChange={(qf) => {
                  setFilters({
                    ...filters,
                    category: qf.category,
                    types: qf.types ? [...qf.types] : undefined,
                    context: qf.context,
                    timeRange: qf.timeRange,
                    rootEventsOnly: qf.rootEventsOnly,
                    sequenceRange: qf.sequenceRange,
                  });
                }}
                onSearch={() => {}}
                isLoading={isLoading}
              />
            </div>
          )}

          {/* Active Filters Summary */}
          {(filters.category ||
            filters.searchQuery ||
            filters.timeRange ||
            filters.campaignDates ||
            filters.rootEventsOnly) && (
            <div className="border-border-theme-subtle flex items-center gap-2 border-t pt-2">
              <span className="text-text-theme-muted text-sm">Active:</span>
              <button
                onClick={reset}
                className="text-accent hover:text-accent/80 text-sm transition-colors"
              >
                Clear all filters
              </button>
            </div>
          )}
        </div>
      </Card>

      {/* Error State */}
      {error && (
        <Card className="mb-6 border-red-500/50 bg-red-500/10">
          <div className="flex items-center gap-3 text-red-400">
            <AppIcon name="error" />
            <span>{error.message}</span>
          </div>
        </Card>
      )}

      {/* Results Header */}
      <div className="mb-4 flex items-center justify-between">
        <div className="text-text-theme-secondary">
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
              {pagination.total !== allEvents.length && (
                <span className="text-text-theme-muted">
                  {' '}
                  (showing {allEvents.length})
                </span>
              )}
            </span>
          )}
        </div>
      </div>

      {/* Timeline */}
      <Card className="overflow-hidden p-0">
        <EventTimeline
          events={allEvents}
          onEventClick={handleEventClick}
          onLoadMore={loadMore}
          hasMore={pagination.hasMore}
          isLoading={isLoading}
          selectedEventId={selectedEventId || undefined}
          maxHeight="calc(100vh - 400px)"
        />
      </Card>

      {/* Selected Event Details */}
      {selectedEventId && (
        <Card className="mt-6">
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
    </PageLayout>
  );
}
