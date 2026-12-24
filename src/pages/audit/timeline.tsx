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
import { SvgIcon } from '@/components/ui/SvgIcon';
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
            <SvgIcon
              size="control"
              className={`text-text-theme-secondary h-5 w-5 ${isLoading ? 'animate-spin' : ''}`}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
              />
            </SvgIcon>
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
                <SvgIcon
                  size="inline"
                  className="h-4 w-4"
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    strokeWidth={2}
                    d="M12 6V4m0 2a2 2 0 100 4m0-4a2 2 0 110 4m-6 8a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4m6 6v10m6-2a2 2 0 100-4m0 4a2 2 0 110-4m0 4v2m0-6V4"
                  />
                </SvgIcon>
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
            <SvgIcon
              size="control"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </SvgIcon>
            <span>{error.message}</span>
          </div>
        </Card>
      )}

      {/* Results Header */}
      <div className="mb-4 flex items-center justify-between">
        <div className="text-text-theme-secondary">
          {isLoading ? (
            <span className="flex items-center gap-2">
              <SvgIcon
                size="inline"
                className="h-4 w-4 animate-spin"
                fill="none"
                viewBox="0 0 24 24"
              >
                <circle
                  className="opacity-25"
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  strokeWidth="4"
                />
                <path
                  className="opacity-75"
                  fill="currentColor"
                  d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
                />
              </SvgIcon>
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
