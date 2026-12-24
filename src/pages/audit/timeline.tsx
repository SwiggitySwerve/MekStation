/** What happened in the open campaign, and in this session's battles. */

import Link from 'next/link';
import { useCallback, useMemo, useState } from 'react';

import {
  EventTimeline,
  ExportButton,
  TimelineFilters,
} from '@/components/audit/timeline';
import {
  buttonClasses,
  EmptyState,
  IconButton,
  Notice,
  PageLayout,
} from '@/components/ui';
import { useEventTimeline } from '@/hooks/audit';
import { useCampaignEventStore } from '@/hooks/audit/useCampaignEventStore';
import { IBaseEvent } from '@/types/events';

const OPEN_CAMPAIGNS = (
  <Link href="/gameplay/campaigns" className={buttonClasses('primary')}>
    Open Campaigns
  </Link>
);

export default function AuditTimelinePage(): React.ReactElement {
  const [selectedEventId, setSelectedEventId] = useState<string>();
  const { eventStore, campaignToday, hasNoCampaign, reload } =
    useCampaignEventStore();
  const everything = useMemo(() => eventStore.getAllEvents(), [eventStore]);
  const {
    allEvents,
    isLoading,
    error,
    filters,
    pagination,
    setFilters,
    loadMore,
    readMatches,
  } = useEventTimeline({ eventStore, pageSize: 50, infiniteScroll: true });

  const handleEventClick = useCallback((event: IBaseEvent) => {
    setSelectedEventId((shown) => (shown === event.id ? undefined : event.id));
  }, []);

  return (
    <PageLayout
      title="Event Timeline"
      subtitle="What happened in your campaign, newest first"
      maxWidth="wide"
      headerContent={
        <div className="flex items-center gap-2">
          <ExportButton
            count={pagination.total}
            readEvents={readMatches}
            filename="event-timeline"
          />
          <IconButton
            icon="refresh"
            label="Refresh timeline"
            onClick={reload}
          />
        </div>
      }
    >
      {error && <Notice className="mb-4">{error.message}</Notice>}
      {everything.length === 0 ? (
        hasNoCampaign ? (
          <EmptyState
            title="No Campaign Is Open"
            message="Open one to see what happened in it."
            action={OPEN_CAMPAIGNS}
          />
        ) : (
          <EmptyState
            title="No Events Yet"
            message="Advance a day or finish a battle, and it shows up here."
          />
        )
      ) : (
        <>
          {hasNoCampaign && (
            <Notice tone="info" className="mb-4" action={OPEN_CAMPAIGNS}>
              No campaign is open. These events are from this session.
            </Notice>
          )}
          <TimelineFilters
            filters={filters}
            onChange={setFilters}
            events={everything}
            campaignToday={campaignToday}
            keepSearches
          />
          <p className="text-text-theme-secondary mb-2 text-sm" role="status">
            {pagination.total} {pagination.total === 1 ? 'event' : 'events'}
            {pagination.hasMore && `, showing ${allEvents.length}`}
          </p>
          {pagination.total > 0 && (
            <EventTimeline
              events={allEvents}
              history={everything}
              onEventClick={handleEventClick}
              onLoadMore={loadMore}
              hasMore={pagination.hasMore}
              isLoading={isLoading}
              selectedEventId={selectedEventId}
              maxHeight="max(20rem, calc(100vh - 18rem))"
            />
          )}
        </>
      )}
    </PageLayout>
  );
}
