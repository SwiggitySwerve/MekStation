/**
 * A solo journal starts with a rules-bearing snapshot. No implicit upgrade
 * from a historical snapshot. The published campaign pack stays at v1.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import {
  EVENT_JOURNAL_MAX_PAGE_SIZE,
  ROOT_EVENT_BRANCH_ID,
} from '@/lib/events/journal/EventJournalContract';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  CAMPAIGN_BASELINE_SCHEMA_PACK,
  soloSnapshotPayloadSchema,
} from '@/lib/events/replay/CampaignBaselineSchemaPack';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import {
  createEmptyCampaignState,
  isCampaignEvent,
  SOLO_CAMPAIGN_SNAPSHOT_VERSION,
} from '@/types/campaign/CampaignSync';

import { applyCampaignEvent } from '../sync/applyCampaignEvent';
import {
  computeCampaignStateDigest,
  type ICampaignJournalEnvelope,
} from '../sync/JournalCampaignEventStore';
import {
  createJournalNativeMarker,
  type ICampaignCutoverMarker,
} from './campaignAuthorityMigration';
import { campaignStreamRef } from './campaignLaunchHead';

const events = CAMPAIGN_BASELINE_SCHEMA_PACK.map((event) =>
  event.eventType !== 'CampaignSnapshotPublished'
    ? event
    : {
        eventType: event.eventType,
        targetSchemaVersion: SOLO_CAMPAIGN_SNAPSHOT_VERSION,
        schemas: [
          {
            schemaVersion: SOLO_CAMPAIGN_SNAPSHOT_VERSION,
            schemaId: 'campaign.CampaignSnapshotPublished.v2-solo',
            parse: (payload: unknown) =>
              soloSnapshotPayloadSchema.parse(payload),
          },
        ],
        transitions: [],
      },
);
const registry = new ReplaySchemaRegistry({ events });
const fingerprint = registry.fingerprintPipeline(
  events.map((event) => ({
    eventType: event.eventType,
    schemaVersion: event.targetSchemaVersion,
  })),
);

export function soloJournalMarker(campaignId: string): ICampaignCutoverMarker {
  return {
    ...createJournalNativeMarker(campaignId),
    schemaPipelineFingerprint: fingerprint,
  };
}

/** Verify stored event bytes, the contiguous chain, the payload and the
 * source's projected digest before trusting a rules revision or a roster. */
export function readSoloJournalState(
  db: Database.Database,
  campaignId: string,
  revision: number,
  baseRevision?: number,
): {
  readonly journalState: ICampaignAuthoritativeState;
  readonly journalBase: ICampaignAuthoritativeState | undefined;
} {
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(db);
  let state = createEmptyCampaignState(campaignId);
  // Hold the editor's original projection during this same verified fold.
  // A stale edit can explain a conflict without trusting client values.
  let journalBase: typeof state | undefined;
  let afterRevision = 0;
  let previous: string | null = null;
  for (;;) {
    const page = journal.readStreamPage({
      ...campaignStreamRef(campaignId),
      branchId: ROOT_EVENT_BRANCH_ID,
      afterRevision,
      limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
    });
    for (const row of page) {
      const { campaignEvent: event, expectedPostStateDigest } = row.payload;
      if (
        row.streamRevision !== afterRevision + 1 ||
        row.previousStreamEventDigest !== previous ||
        !isCampaignEvent(event) ||
        event.sequence !== afterRevision ||
        event.campaignId !== campaignId ||
        row.eventType !== event.type ||
        row.authorityType !== 'campaign-source' ||
        row.authorityId !== campaignId ||
        (afterRevision === 0 && event.type !== 'CampaignSnapshotPublished')
      )
        throw new Error('Invalid solo campaign journal chain');
      registry.upcast(row.eventType, row.eventVersion, event.payload);
      state = applyCampaignEvent(state, event);
      if (
        state.campaignId !== campaignId ||
        (event.type === 'CampaignSnapshotPublished' &&
          (event.payload.revision !== event.sequence ||
            !expectedPostStateDigest)) ||
        (expectedPostStateDigest !== null &&
          expectedPostStateDigest !== computeCampaignStateDigest(state))
      )
        throw new Error('Campaign journal projection failed its digest');
      previous = row.eventDigest;
      afterRevision = row.streamRevision;
      if (afterRevision === baseRevision) journalBase = state;
    }
    if (page.length < EVENT_JOURNAL_MAX_PAGE_SIZE) break;
  }
  if (afterRevision !== revision)
    throw new Error('Campaign journal head disagrees with the event log');
  return { journalState: state, journalBase };
}
