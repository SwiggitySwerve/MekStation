/**
 * A solo journal starts with a rules-bearing snapshot. No implicit upgrade
 * from a historical snapshot. The published campaign pack stays at v1.
 * @spec openspec/specs/campaign-authority/spec.md
 */
import type Database from 'better-sqlite3';

import type { ICampaignCutoverMarker } from '@/lib/campaign/authority/campaignCutoverMarker';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';

import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import {
  CURRENT_EVENT_CANONICALIZER_VERSION,
  EVENT_JOURNAL_MAX_PAGE_SIZE,
  ROOT_EVENT_BRANCH_ID,
} from '@/lib/events/journal/EventJournalContract';
import { scanSQLiteStreamPage } from '@/lib/events/journal/SQLiteEventJournalHydration';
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

import { type ICampaignJournalEnvelope } from '../sync/JournalCampaignEventStore';
import { createJournalNativeMarker } from './campaignAuthorityMigration';
import { campaignStreamRef } from './campaignLaunchHead';
import {
  getSoloSnapshotProofCache,
  hashSoloJournalRowTuple,
} from './soloJournalProofCache';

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
const historical = new ReplaySchemaRegistry({
  events: CAMPAIGN_BASELINE_SCHEMA_PACK,
});
const fingerprint = registry.fingerprintPipeline(
  events.map((event) => ({
    eventType: event.eventType,
    schemaVersion: event.targetSchemaVersion,
  })),
);

interface ISoloChainLinkCheck {
  readonly streamType: string;
  readonly streamId: string;
  readonly branchId: string;
  readonly streamRevision: number;
  readonly previousStreamEventDigest: string | null;
  readonly eventType: string;
  readonly authorityType: string;
  readonly authorityId: string;
  readonly eventSequence: number;
  readonly eventCampaignId: string;
  readonly campaignEventType: string;
}

export function soloJournalMarker(campaignId: string): ICampaignCutoverMarker {
  return {
    ...createJournalNativeMarker(campaignId),
    schemaPipelineFingerprint: fingerprint,
  };
}

function materializeVerifiedSnapshotState(
  payloadJson: string,
): ICampaignAuthoritativeState {
  const envelope = JSON.parse(payloadJson) as ICampaignJournalEnvelope;
  const event = envelope.campaignEvent;
  if (!isCampaignEvent(event) || event.type !== 'CampaignSnapshotPublished') {
    throw new Error('Invalid solo campaign journal chain');
  }
  return event.payload.state;
}

function assertSoloChainLink(
  link: ISoloChainLinkCheck,
  stream: ReturnType<typeof campaignStreamRef>,
  campaignId: string,
  afterRevision: number,
  previous: string | null,
): void {
  if (
    link.streamType !== stream.streamType ||
    link.streamId !== stream.streamId ||
    link.branchId !== ROOT_EVENT_BRANCH_ID ||
    link.streamRevision !== afterRevision + 1 ||
    link.previousStreamEventDigest !== previous ||
    link.eventSequence !== afterRevision ||
    link.eventCampaignId !== campaignId ||
    link.eventType !== link.campaignEventType ||
    link.authorityType !== 'campaign-source' ||
    link.authorityId !== campaignId ||
    (afterRevision === 0 &&
      link.campaignEventType !== 'CampaignSnapshotPublished')
  ) {
    throw new Error('Invalid solo campaign journal chain');
  }
}

function assertSoloSnapshotProjection(
  snapshotStateCampaignId: string,
  snapshotRevision: number | undefined,
  eventSequence: number,
  expectedPostStateDigest: string | null,
  campaignId: string,
): void {
  if (
    snapshotStateCampaignId !== campaignId ||
    snapshotRevision !== eventSequence ||
    !expectedPostStateDigest
  ) {
    throw new Error('Campaign journal projection failed its digest');
  }
}

/** Verify stored event bytes, the contiguous chain, the payload and the
 * source's projected digest before trusting a rules revision or a roster. */
export function readSoloJournalState(
  db: Database.Database,
  campaignId: string,
  revision: number,
  baseRevision?: number,
  shared?: {
    readonly scope: 'shared';
    readonly onRemoval?: (participantId: string) => void;
  },
): {
  readonly journalState: ICampaignAuthoritativeState;
  readonly journalBase: ICampaignAuthoritativeState | undefined;
} {
  const stream = campaignStreamRef(campaignId);
  const proofCache = getSoloSnapshotProofCache(db);
  let state: ICampaignAuthoritativeState | null = null;
  let pendingSnapshotJson: string | null = null;
  // Hold the editor's original projection during this same verified fold.
  // A stale edit can explain a conflict without trusting client values.
  let journalBase: ICampaignAuthoritativeState | undefined;
  let baseSnapshotJson: string | null = null;
  let afterRevision = 0;
  let previous: string | null = null;

  for (;;) {
    const pageCount = scanSQLiteStreamPage<ICampaignJournalEnvelope>(
      db,
      {
        ...stream,
        branchId: ROOT_EVENT_BRANCH_ID,
        afterRevision,
        limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
      },
      (rawRow, rawRelations, hydrate) => {
        const rowFingerprint =
          typeof rawRow.eventId === 'string' &&
          typeof rawRow.payloadJson === 'string'
            ? hashSoloJournalRowTuple(rawRow, rawRelations, fingerprint)
            : null;
        const cachedProof =
          rowFingerprint !== null ? proofCache.get(rowFingerprint) : undefined;

        if (
          cachedProof !== undefined &&
          typeof rawRow.payloadJson === 'string'
        ) {
          assertSoloChainLink(
            {
              ...cachedProof,
              campaignEventType: cachedProof.eventType,
            },
            stream,
            campaignId,
            afterRevision,
            previous,
          );
          if (
            cachedProof.eventType !== 'CampaignSnapshotPublished' ||
            cachedProof.eventVersion !== SOLO_CAMPAIGN_SNAPSHOT_VERSION ||
            cachedProof.canonicalizerVersion !==
              CURRENT_EVENT_CANONICALIZER_VERSION
          ) {
            throw new Error('Invalid solo campaign journal chain');
          }
          assertSoloSnapshotProjection(
            cachedProof.snapshotStateCampaignId,
            cachedProof.snapshotRevision,
            cachedProof.eventSequence,
            cachedProof.expectedPostStateDigest,
            campaignId,
          );
          state = null;
          pendingSnapshotJson = rawRow.payloadJson;
          previous = cachedProof.eventDigest;
          afterRevision = cachedProof.streamRevision;
          if (afterRevision === baseRevision) {
            journalBase = undefined;
            baseSnapshotJson = rawRow.payloadJson;
          }
          return;
        }

        const row = hydrate();
        const { campaignEvent: event, expectedPostStateDigest } = row.payload;
        if (!isCampaignEvent(event)) {
          throw new Error('Invalid solo campaign journal chain');
        }
        assertSoloChainLink(
          {
            streamType: row.streamType,
            streamId: row.streamId,
            branchId: row.branchId,
            streamRevision: row.streamRevision,
            previousStreamEventDigest: row.previousStreamEventDigest,
            eventType: row.eventType,
            authorityType: row.authorityType,
            authorityId: row.authorityId,
            eventSequence: event.sequence,
            eventCampaignId: event.campaignId,
            campaignEventType: event.type,
          },
          stream,
          campaignId,
          afterRevision,
          previous,
        );
        // A shared campaign can have a verified v1 prefix. Solo-only
        // histories still require the original rules-bearing genesis.
        const historicalSnapshot =
          shared?.scope === 'shared' &&
          event.type === 'CampaignSnapshotPublished' &&
          row.eventVersion === 1;
        (historicalSnapshot ? historical : registry).upcast(
          row.eventType,
          row.eventVersion,
          event.payload,
        );
        if (event.type === 'ParticipantRemoved')
          shared?.onRemoval?.(event.payload.participantId);
        if (event.type === 'CampaignSnapshotPublished') {
          state = applyCampaignEvent(
            createEmptyCampaignState(campaignId),
            event,
          );
          pendingSnapshotJson = null;
          assertSoloSnapshotProjection(
            state.campaignId,
            event.payload.revision,
            event.sequence,
            expectedPostStateDigest,
            campaignId,
          );
        } else {
          if (state === null) {
            state =
              pendingSnapshotJson !== null
                ? materializeVerifiedSnapshotState(pendingSnapshotJson)
                : createEmptyCampaignState(campaignId);
            pendingSnapshotJson = null;
          }
          state = applyCampaignEvent(state, event);
          if (state.campaignId !== campaignId) {
            throw new Error('Campaign journal projection failed its digest');
          }
        }
        if (
          expectedPostStateDigest !== null &&
          expectedPostStateDigest !== computeCampaignStateDigest(state)
        ) {
          throw new Error('Campaign journal projection failed its digest');
        }

        if (
          rowFingerprint !== null &&
          !historicalSnapshot &&
          event.type === 'CampaignSnapshotPublished' &&
          expectedPostStateDigest !== null &&
          event.payload.revision === event.sequence
        ) {
          proofCache.set(
            rowFingerprint,
            Object.freeze({
              streamType: row.streamType,
              streamId: row.streamId,
              branchId: row.branchId,
              streamRevision: row.streamRevision,
              previousStreamEventDigest: row.previousStreamEventDigest,
              eventDigest: row.eventDigest,
              eventType: 'CampaignSnapshotPublished',
              eventVersion: row.eventVersion,
              canonicalizerVersion: row.canonicalizerVersion,
              authorityType: row.authorityType,
              authorityId: row.authorityId,
              eventSequence: event.sequence,
              eventCampaignId: event.campaignId,
              snapshotRevision: event.payload.revision,
              snapshotStateCampaignId: state.campaignId,
              expectedPostStateDigest,
            }),
          );
        }

        previous = row.eventDigest;
        afterRevision = row.streamRevision;
        if (afterRevision === baseRevision) {
          if (
            event.type === 'CampaignSnapshotPublished' &&
            typeof rawRow.payloadJson === 'string'
          ) {
            journalBase = undefined;
            baseSnapshotJson = rawRow.payloadJson;
          } else {
            journalBase = state;
            baseSnapshotJson = null;
          }
        }
      },
    );
    if (pageCount < EVENT_JOURNAL_MAX_PAGE_SIZE) break;
  }
  if (afterRevision !== revision)
    throw new Error('Campaign journal head disagrees with the event log');
  const journalState =
    state ??
    (pendingSnapshotJson !== null
      ? materializeVerifiedSnapshotState(pendingSnapshotJson)
      : createEmptyCampaignState(campaignId));
  const resolvedBase =
    baseSnapshotJson !== null
      ? materializeVerifiedSnapshotState(baseSnapshotJson)
      : journalBase !== undefined
        ? (JSON.parse(
            JSON.stringify(journalBase),
          ) as ICampaignAuthoritativeState)
        : undefined;
  return { journalState, journalBase: resolvedBase };
}
