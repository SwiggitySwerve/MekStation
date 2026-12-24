/**
 * The events the Timeline page browses: the event store's own, plus the open
 * campaign's saved activity log, which survives a reload.
 */

import { useEffect, useMemo, useState } from 'react';
import { useStore } from 'zustand';

import type { IActivityLogEntry } from '@/types/campaign/ActivityLog';

import {
  EventStoreService,
  getEventStore,
} from '@/lib/events/EventStoreService';
import { useCampaignStore } from '@/stores/campaign/useCampaignStore';
import { EventCategory, type IBaseEvent } from '@/types/events';

const CATEGORY: Partial<Record<IActivityLogEntry['category'], EventCategory>> =
  {
    medical: EventCategory.Pilot,
    personnel: EventCategory.Pilot,
    technical: EventCategory.Repair,
  };

const DAY_MS = 86_400_000;

/**
 * The date of an entry. One saved without it counts from the campaign's first
 * day, and can be a day late: a finished day was counted as the next one.
 */
function dateOf(entry: IActivityLogEntry, start?: Date): string | undefined {
  if (entry.campaignDate) return entry.campaignDate;
  return start
    ? new Date(start.getTime() + entry.campaignDay * DAY_MS)
        .toISOString()
        .slice(0, 10)
    : undefined;
}

/** One activity entry in the timeline's event shape; its id is kept. */
function toEvent(
  entry: IActivityLogEntry,
  campaignId: string,
  start?: Date,
): Omit<IBaseEvent, 'sequence'> {
  const campaignDate = dateOf(entry, start);
  return {
    id: entry.id,
    timestamp: entry.timestamp,
    category: CATEGORY[entry.category] ?? EventCategory.Campaign,
    type: `campaign.${entry.category}`,
    payload: {
      message: `${campaignDate ?? `Day ${entry.campaignDay}`}: ${entry.message}`,
      ...(campaignDate ? { campaignDate } : {}),
      ...entry.payload,
    },
    ...(entry.causedBy && {
      causedBy: { eventId: entry.causedBy, relationship: 'triggered' },
    }),
    context: {
      campaignId,
      ...('pilotId' in entry.payload ? { pilotId: entry.payload.pilotId } : {}),
      ...('unitId' in entry.payload ? { unitId: entry.payload.unitId } : {}),
      ...(entry.about?.pilotId && { pilotId: entry.about.pilotId }),
      ...(entry.about?.unitId && { unitId: entry.about.unitId }),
      ...(entry.about?.matchId && { gameId: entry.about.matchId }),
    },
  };
}

export interface ICampaignEventStore {
  /** Both sources, numbered oldest to newest. */
  readonly eventStore: EventStoreService;
  /** Today in the open campaign, as an ISO day. */
  readonly campaignToday?: string;
  /** False once the page has loaded and no campaign is open. */
  readonly hasNoCampaign: boolean;
  /** Read the event store again. */
  readonly reload: () => void;
}

export function useCampaignEventStore(): ICampaignEventStore {
  const store = useCampaignStore();
  const campaignId = useStore(store, (state) => state.campaign?.id);
  const activityLog = useStore(store, (state) => state.activityLog);
  const startDate = useStore(
    store,
    (state) => state.campaign?.campaignStartDate,
  );
  const currentDate = useStore(store, (state) => state.campaign?.currentDate);
  const [revision, setRevision] = useState(0);
  // The saved campaign is only in the browser: the server render has none.
  const [isMounted, setIsMounted] = useState(false);
  useEffect(() => setIsMounted(true), []);

  const eventStore = useMemo(() => {
    // `revision` re-reads the event store, which does not notify.
    void revision;
    const recorded = getEventStore().getAllEvents();
    const ids = new Set(recorded.map((event) => event.id));
    // The log is shared by every campaign in this browser. An entry saved
    // without a campaign cannot be told apart, so it is shown.
    const saved = campaignId
      ? activityLog
          .filter((entry) => (entry.campaignId ?? campaignId) === campaignId)
          .filter((entry) => !ids.has(entry.id))
          .map((entry) => toEvent(entry, campaignId, startDate))
      : [];
    // Stable sort: entries of one instant keep the order they were written.
    const ordered = [...saved, ...recorded].sort((a, b) =>
      a.timestamp.localeCompare(b.timestamp),
    );
    const merged = new EventStoreService();
    ordered.forEach((event, index) =>
      merged.append({ ...event, sequence: index + 1 }),
    );
    return merged;
  }, [activityLog, campaignId, startDate, revision]);

  return {
    eventStore,
    campaignToday: isMounted
      ? currentDate?.toISOString().slice(0, 10)
      : undefined,
    hasNoCampaign: isMounted && !campaignId,
    reload: () => setRevision((value) => value + 1),
  };
}
