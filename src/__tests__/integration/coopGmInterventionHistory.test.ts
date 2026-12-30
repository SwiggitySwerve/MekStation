/**
 * A co-op GM funds correction reaches the campaign record's intervention
 * history (roadmap unit U97).
 *
 * Real SQLite on a temp file, a journal-native campaign created through the
 * live item route, a co-op host registered in the shared campaign host
 * registry, and the real socket binder with one host socket and one guest
 * socket (joined by room code). The record is re-read through the live GET
 * route, as the GM ledger page's refresh and a page reload read it.
 *
 * - (R1) the host's ApplyGmIntervention commits FundsChanged and the saved
 *   record's gmInterventionEvents gains one entry holding the public summary,
 *   the signed delta, the intervention id and the commit sequence, with no
 *   GM-private metadata; the control plane's persisted rows list it; a resend
 *   of the same intent and a refused debit add no entry.
 * - (R2) the guest's frames and the guest mirror's projected campaign carry
 *   no intervention history and no intervention id (control row).
 *
 * Every row records what it read before asserting (U35E_ROWS_DIR).
 */

import type { ICampaignEvent } from '@/types/campaign/CampaignSync';

import {
  callId,
  createJournalNative,
  eventTypes,
  flushMeasurements,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import {
  answerTo,
  joined,
  type RowSocket,
} from '@/__tests__/api/campaigns/campaignRowSocketFixture';
import { buildPersistedCampaignEventRows } from '@/components/campaign/gm/GmCampaignInterventionControlPlane.helpers';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { applyAuthoritativeStateToGuestCampaign } from '@/lib/campaign/coop/campaignMirrorProjection';
import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

const MATCH_ID = 'match-u97';
const HOST = 'pid_host';
const GUEST = 'pid_guest';
const SUMMARY = 'Merchant charge corrected by +2,500 C-bills.';
const measurements: Record<string, unknown> = {};

/** The ApplyGmIntervention host frame the GM sends for one approval. */
function gmIntervention(
  campaignId: string,
  interventionId: string,
  deltaCBills: number,
  summary: string = SUMMARY,
): Record<string, unknown> {
  return {
    kind: 'CampaignHostIntent',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId: HOST,
    intent: {
      kind: 'ApplyGmIntervention',
      campaignId,
      intentId: `gm-intervention-${interventionId}`,
      payload: { interventionId, summary, deltaCBills },
    },
  };
}

/** The committed campaign events among `socket`'s frames from `from` on. */
function eventsFrom(socket: RowSocket, from: number): ICampaignEvent[] {
  return socket.sent
    .slice(from)
    .filter((f) => f.kind === 'CampaignEvent')
    .map((f) => (f as unknown as { event: ICampaignEvent }).event);
}

/** The saved record's intervention history, read through the live GET route. */
async function recordHistory(id: string): Promise<{
  readonly version: unknown;
  readonly balance: unknown;
  readonly gmInterventionEvents: unknown;
}> {
  const read = await callId('GET', id);
  const body = (read.json as { body?: Record<string, unknown> }).body ?? {};
  return {
    version: read.json.version,
    balance: (body.finances as { balance?: unknown } | undefined)?.balance,
    gmInterventionEvents: body.gmInterventionEvents ?? null,
  };
}

/** A journal-native campaign with a live host, a host socket and a guest socket. */
async function liveSession(id: string): Promise<{
  host: RowSocket;
  guest: RowSocket;
  before: number;
}> {
  const { record } = await createJournalNative(id);
  const entry = await getCampaignHostRegistry().register(MATCH_ID, {
    campaignId: id,
    hostPlayerId: HOST,
    roomCode: 'ABC234',
    state: authoritativeStateFromSerializedCampaign(record),
  });
  const host = await joined(MATCH_ID, HOST, 'host');
  const guest = await joined(MATCH_ID, GUEST, 'guest');
  return { host, guest, before: entry.host.getState().balance };
}

describe('U97 a co-op GM funds correction reaches the record intervention history', () => {
  useTempCampaignDatabase('u97-gm-history-');

  afterEach(() => {
    _resetCampaignHostRegistry();
  });

  afterAll(async () => {
    await flushMeasurements('u97-coop-gm-history', measurements);
  });

  it('(R1) the committed ApplyGmIntervention writes one history entry with the four fields; a resend and a refusal add none', async () => {
    const id = 'u97-history';
    const { host, guest, before } = await liveSession(id);
    const recordBefore = await recordHistory(id);

    const g0 = guest.sent.length;
    const h0 = host.sent.length;
    const u97a = 'gm-intervention-gm-ledger-merchant-reversal-u97a';
    host.inbound(gmIntervention(id, 'gm-ledger-merchant-reversal-u97a', 2500));
    // Answered before the resend, so this ack cannot pass for the resend's.
    const commitAnswer = await answerTo(host, h0, u97a);
    const committed = eventsFrom(guest, g0)[0];
    const afterCommit = await recordHistory(id);

    const h1 = host.sent.length;
    host.inbound(gmIntervention(id, 'gm-ledger-merchant-reversal-u97a', 2500));
    const resendAnswer = await answerTo(host, h1, u97a);
    // A second commit could arrive after the host acknowledged the resend.
    await new Promise((resolve) => setTimeout(resolve, 300));
    const afterResend = await recordHistory(id);

    const h2 = host.sent.length;
    host.inbound(
      gmIntervention(
        id,
        'gm-debit-u97-over',
        -(before + 2500 + 1),
        'Overdraw.',
      ),
    );
    const refusal = await answerTo(
      host,
      h2,
      'gm-intervention-gm-debit-u97-over',
    );
    const afterRefusal = await recordHistory(id);

    const history = (afterRefusal.gmInterventionEvents ?? []) as readonly {
      interventionId?: string;
      type: string;
    }[];
    const reloadRows = buildPersistedCampaignEventRows(
      afterCommit.gmInterventionEvents as never,
      undefined,
      '3025-01-01T00:00:00.000Z',
    ).playerRows.map((row) => ({
      id: row.id,
      summary: row.publicEffect.summary,
      interventionRecordId: row.interventionRecordId,
    }));
    measurements.R1 = {
      before,
      recordBefore,
      committed,
      afterCommit,
      resendHostFrames: host.sent.slice(h1, h2),
      afterResend,
      refusalHostFrames: host.sent.slice(h2),
      afterRefusal,
      reloadRows,
      types: eventTypes(id),
    };

    expect([commitAnswer.kind, resendAnswer.kind, refusal.kind]).toEqual([
      'IntentAck',
      'IntentAck',
      'Error',
    ]);
    expect(committed?.type).toBe('FundsChanged');
    expect(afterCommit.gmInterventionEvents).toEqual([
      {
        type: 'gm.campaign.funds_transaction_corrected',
        domain: 'economy',
        family: 'funds-transaction',
        interventionId: 'gm-ledger-merchant-reversal-u97a',
        transactionId: `campaign-event:${id}:${committed?.sequence}`,
        changedStateRefs: [`campaign:${id}:finances`],
        publicSummary: SUMMARY,
        before: { balanceCents: before * 100, transactionIds: [] },
        after: {
          balanceCents: (before + 2500) * 100,
          transaction: {
            id: `campaign-event:${id}:${committed?.sequence}`,
            type: 'miscellaneous',
            amountCents: 250_000,
            date: expect.any(String),
            description: SUMMARY,
          },
        },
      },
    ]);
    expect(afterCommit.balance).toBe(before + 2500);
    expect(reloadRows).toEqual([
      {
        id: 'persisted:gm-ledger-merchant-reversal-u97a:0',
        summary: SUMMARY,
        interventionRecordId: 'gm-ledger-merchant-reversal-u97a',
      },
    ]);
    expect(afterResend.gmInterventionEvents).toEqual(
      afterCommit.gmInterventionEvents,
    );
    expect(history.map((e) => e.interventionId)).toEqual([
      'gm-ledger-merchant-reversal-u97a',
    ]);
    expect(eventTypes(id).filter((t) => t === 'FundsChanged')).toHaveLength(1);
  }, 30000);

  it('(R2) the guest frames and the guest mirror carry no intervention history or id', async () => {
    const id = 'u97-guest';
    const { host, guest, before } = await liveSession(id);

    const g0 = guest.sent.length;
    const h0 = host.sent.length;
    host.inbound(gmIntervention(id, 'gm-ledger-merchant-reversal-u97g', 2500));
    const answer = await answerTo(
      host,
      h0,
      'gm-intervention-gm-ledger-merchant-reversal-u97g',
    );
    // A delayed frame could disclose the intent id after the host's reply.
    await new Promise((resolve) => setTimeout(resolve, 100));
    const guestFrames = guest.sent.slice(g0);
    const allGuestFrames = JSON.stringify(guest.sent);

    // The guest mirror: every snapshot and event frame the guest got, folded
    // in order from an empty state, projected onto a guest campaign the way
    // the mirror store projects it.
    const guestEvents = guest.sent
      .filter(
        (f) => f.kind === 'CampaignSnapshot' || f.kind === 'CampaignEvent',
      )
      .map((f) => (f as unknown as { event: ICampaignEvent }).event);
    const folded = guestEvents.reduce(
      (state, event) => applyCampaignEvent(state, event),
      createEmptyCampaignState(id),
    );
    const mirror = applyAuthoritativeStateToGuestCampaign(
      { ...createCampaign('U97 Guest Mirror', 'mercenary'), id },
      folded,
    );

    measurements.R2 = {
      before,
      guestFrames,
      guestEventTypes: guestEvents.map((e) => e.type),
      foldedBalance: folded.balance,
      mirrorHasHistory: 'gmInterventionEvents' in mirror,
      mirrorBalance: mirror.finances.balance.amount,
    };

    expect(answer.kind).toBe('IntentAck');
    expect(guestFrames).toHaveLength(1);
    const funds = eventsFrom(guest, g0)[0];
    expect(funds?.type).toBe('FundsChanged');
    expect(Object.keys(funds?.payload ?? {}).sort()).toEqual([
      'balance',
      'delta',
      'reason',
    ]);
    expect(allGuestFrames).not.toContain('gm-ledger-merchant-reversal-u97g');
    expect(allGuestFrames).not.toContain('gmInterventionEvents');
    expect(folded.balance).toBe(before + 2500);
    expect(mirror.gmInterventionEvents).toBeUndefined();
    expect(mirror.finances.balance.amount).toBe(before + 2500);
  }, 30000);
});
