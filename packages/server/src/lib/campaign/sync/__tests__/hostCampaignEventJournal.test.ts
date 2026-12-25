/**
 * Host-log journal adapter pages CampaignMatchHost events as a campaign
 * stream and refuses append (task 3.5).
 */

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import {
  appendScopeScript,
  closeCampaignDeliveryHarness,
  issueTestGrant,
  mintGrantPrincipal,
  openCampaignDeliveryHarness,
  PARTICIPANT_PLAYER,
} from '@/lib/campaign/delivery/__tests__/grantProjectionHarness';
import { projectCampaignStreamForGrant } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import { appendCampaignEvent } from '@/lib/campaign/sync/__tests__/appendCampaignEvent.test-helpers';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { InMemoryCampaignEventStore } from '@/lib/campaign/sync/InMemoryCampaignEventStore';
import {
  CAMPAIGN_STREAM_TYPE,
  JournalCampaignEventStore,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { ROOT_EVENT_BRANCH_ID } from '@/lib/events/journal/EventJournalContract';

import { createHostCampaignEventJournal } from '../hostCampaignEventJournal';

const CAMPAIGN_ID = 'campaign-host-journal';
const TS = '2026-08-22T16:30:00.000Z';

function dayAdvanced(
  sequence: number,
  campaignId = CAMPAIGN_ID,
): ICampaignEvent {
  return freezeCampaignEvent({
    type: 'CampaignDayAdvanced',
    sequence,
    campaignId,
    ts: TS,
    authorPlayerId: 'pid_host',
    scope: 'campaign',
    payload: { newDay: sequence + 1 },
  });
}

function pageAfter(afterRevision: number, limit: number) {
  return {
    streamType: CAMPAIGN_STREAM_TYPE,
    streamId: CAMPAIGN_ID,
    branchId: ROOT_EVENT_BRANCH_ID,
    afterRevision,
    limit,
  };
}

describe('createHostCampaignEventJournal', () => {
  it('pages host-log events as stored campaign stream rows', async () => {
    const store = new InMemoryCampaignEventStore();
    await appendCampaignEvent(
      store,
      CAMPAIGN_ID,
      freezeCampaignEvent({
        type: 'CampaignDayAdvanced',
        sequence: 0,
        campaignId: CAMPAIGN_ID,
        ts: TS,
        authorPlayerId: 'pid_host',
        scope: 'campaign',
        payload: { newDay: 2 },
      }),
    );
    const journal = createHostCampaignEventJournal(CAMPAIGN_ID, function () {
      return store.getEvents(CAMPAIGN_ID, 0);
    });
    const page = await journal.readStream({
      streamType: CAMPAIGN_STREAM_TYPE,
      streamId: CAMPAIGN_ID,
      branchId: ROOT_EVENT_BRANCH_ID,
      afterRevision: 0,
      limit: 50,
    });
    expect(page).toHaveLength(1);
    expect(page[0]?.payload.campaignEvent.type).toBe('CampaignDayAdvanced');
    expect(page[0]?.streamRevision).toBe(1);
    expect(page[0]?.eventDigest.length).toBeGreaterThan(0);
  });

  it('refuses append so the adapter cannot become a second source writer', async () => {
    const journal = createHostCampaignEventJournal(
      CAMPAIGN_ID,
      async function () {
        return [];
      },
    );
    await expect(
      journal.append({
        streamType: CAMPAIGN_STREAM_TYPE,
        streamId: CAMPAIGN_ID,
        expectedBranchId: ROOT_EVENT_BRANCH_ID,
        expectedRevision: 0,
        commandId: 'cmd-1',
        principal: {
          actorKind: 'system',
          actorId: 'test',
          authorityType: 'test',
          authorityId: CAMPAIGN_ID,
        },
        events: [],
      }),
    ).rejects.toThrow(/read-only|refuses append|projection source/);
  });

  it('ignores a foreign stream id', async () => {
    const journal = createHostCampaignEventJournal(
      CAMPAIGN_ID,
      async function () {
        return [
          freezeCampaignEvent({
            type: 'CampaignDayAdvanced',
            sequence: 0,
            campaignId: CAMPAIGN_ID,
            ts: TS,
            authorPlayerId: 'pid_host',
            scope: 'campaign',
            payload: { newDay: 1 },
          }),
        ];
      },
    );
    const page = await journal.readStream({
      streamType: CAMPAIGN_STREAM_TYPE,
      streamId: 'other-campaign',
      branchId: ROOT_EVENT_BRANCH_ID,
      afterRevision: 0,
      limit: 50,
    });
    expect(page).toEqual([]);
  });

  it('reads no rows past the page and pages the same rows in order', async () => {
    const store = new InMemoryCampaignEventStore();
    for (let sequence = 0; sequence < 7; sequence += 1) {
      await appendCampaignEvent(store, CAMPAIGN_ID, dayAdvanced(sequence));
    }
    const read: number[] = [];
    const journal = createHostCampaignEventJournal(
      CAMPAIGN_ID,
      async (from, limit) => {
        const events = await store.getEvents(CAMPAIGN_ID, from, limit);
        read.push(events.length);
        return events;
      },
    );
    const revisions: number[][] = [];
    for (const after of [0, 3, 6]) {
      const page = await journal.readStream(pageAfter(after, 3));
      revisions.push(page.map((row) => row.streamRevision));
    }
    expect(revisions).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
    expect(read).toEqual([3, 3, 1]);
  });

  it('still fills a page when a row of another campaign is dropped from it', async () => {
    const log = [
      dayAdvanced(0),
      dayAdvanced(1, 'other-campaign'),
      dayAdvanced(2),
      dayAdvanced(3),
    ];
    const journal = createHostCampaignEventJournal(
      CAMPAIGN_ID,
      async (from, limit) =>
        log.filter((event) => event.sequence >= from).slice(0, limit),
    );
    const page = await journal.readStream(pageAfter(0, 2));
    expect(page.map((row) => row.streamRevision)).toEqual([1, 3]);
  });

  it('refuses the projection for a damaged row beyond the first page', async () => {
    const harness = await openCampaignDeliveryHarness();
    try {
      await appendScopeScript(
        harness,
        CAMPAIGN_ID,
        Array.from({ length: 520 }, (_, index) => ({
          scope: 'campaign' as const,
          reason: `row-${index}`,
        })),
      );
      harness.db.exec('DROP TRIGGER event_journal_events_no_update');
      harness.db
        .prepare(
          `UPDATE event_journal_events SET payload_json = replace(payload_json, 'row-510', 'row-xxx')
           WHERE stream_revision = 511`,
        )
        .run();
      const store = new JournalCampaignEventStore(harness.journal);
      const grant = issueTestGrant(harness, {
        campaignId: CAMPAIGN_ID,
        participantId: PARTICIPANT_PLAYER,
        scopes: ['campaign'],
      });
      await expect(
        projectCampaignStreamForGrant(
          {
            ...harness.deps,
            journal: createHostCampaignEventJournal(
              CAMPAIGN_ID,
              (from, limit) => store.getEvents(CAMPAIGN_ID, from, limit),
            ),
          },
          {
            principal: mintGrantPrincipal(PARTICIPANT_PLAYER),
            grantId: grant.grantId,
            cursor: null,
          },
        ),
      ).rejects.toThrow(/digest is invalid/);
      const { mapped } = harness.db
        .prepare('SELECT COUNT(*) AS mapped FROM delivery_event_mapping')
        .get() as { mapped: number };
      expect(mapped).toBe(0);
    } finally {
      await closeCampaignDeliveryHarness(harness);
    }
  });
});
