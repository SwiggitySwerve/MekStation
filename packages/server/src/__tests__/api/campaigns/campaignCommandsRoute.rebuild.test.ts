/**
 * The commands route's PROJECTION_REBUILDING 409 carries the active head
 * (umbrella 16.3 clause A). A reason-only body left the client unable to
 * name the branch the rebuild is replacing.
 */

import type { Body } from 'node-mocks-http';

import type { ICampaignIntent } from '@/types/campaign/CampaignSync';

import { CAMPAIGN_STREAM_TYPE } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import commandsHandler from '@/pages/api/campaigns/[id]/commands';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { postCommand } from './campaignJournalEffectsFixture';
import { seedRow } from './campaignLifecycleGateFixture';
import {
  type IHolder,
  mintHolder,
  seedJournalCampaign,
  storedCampaign,
} from './campaignRouteFixture';

const CAMPAIGN_ID = 'campaign-command-rebuild';
const NOW = '3025-01-03T00:00:00.000Z';
const TTL_MS = 30_000;

function spend(amount: number, intentId = 'intent-rebuild'): ICampaignIntent {
  return {
    campaignId: CAMPAIGN_ID,
    intentId,
    kind: 'SpendFunds',
    payload: { amount, reason: 'repairs' },
  } as unknown as ICampaignIntent;
}

const post = (body: Body, wire: string) => postCommand(CAMPAIGN_ID, body, wire);

describe('campaign commands route during a history rebuild', () => {
  let caller: IHolder;

  beforeEach(async () => {
    resetSQLiteService();
    getSQLiteService({ path: ':memory:' }).initialize();
    const db = getSQLiteService().getDatabase();
    await seedJournalCampaign(CAMPAIGN_ID, NOW);
    new SQLiteEventHistoryBranchStore(db).backfillGenesisBranches();
    seedRow(storedCampaign(CAMPAIGN_ID));
    caller = await mintHolder('command-rebuild');
    bindCampaignSessionParticipant({
      campaignId: CAMPAIGN_ID,
      sessionId: `session-${CAMPAIGN_ID}`,
      participantId: caller.playerId,
      seat: 'player',
      boundAt: '2026-08-23T00:00:00.000Z',
    });
  });

  afterEach(() => {
    resetSQLiteService();
  });

  it('answers PROJECTION_REBUILDING with the active head and appends nothing', async () => {
    const db = getSQLiteService().getDatabase();
    const head = db
      .prepare(
        `SELECT stream_revision AS revision, event_digest AS digest
           FROM event_journal_stream_heads
          WHERE stream_type = ? AND stream_id = ?`,
      )
      .get(CAMPAIGN_STREAM_TYPE, CAMPAIGN_ID) as {
      readonly revision: number;
      readonly digest: string;
    };
    new SQLiteEventHistoryCorrectionLeaseStore(
      db,
      new SQLiteEventHistoryBranchStore(db),
    ).acquireCorrectionLease({
      streamType: CAMPAIGN_STREAM_TYPE,
      streamId: CAMPAIGN_ID,
      owner: 'host-1',
      actor: 'gm-1',
      reason: 'authorized rewind to the prior contract',
      ttlMs: TTL_MS,
      expectedBranchId: 'root',
      expectedRevision: head.revision,
      expectedDigest: head.digest,
      expectedGeneration: 1,
    });

    const result = await post(
      { intent: spend(250_000), commandId: 'cmd-rebuild' },
      caller.wire,
    );

    expect(result.status).toBe(409);
    expect(result.json).toEqual({
      kind: 'blocked',
      reason: 'PROJECTION_REBUILDING',
      recoveryAction: 'retry-after-rebuild',
      activeHead: { branchId: 'root', revision: head.revision },
    });
    const after = db
      .prepare(
        `SELECT stream_revision AS revision FROM event_journal_stream_heads
          WHERE stream_type = ? AND stream_id = ?`,
      )
      .get(CAMPAIGN_STREAM_TYPE, CAMPAIGN_ID) as { readonly revision: number };
    expect(after.revision).toBe(head.revision);
  });
});
