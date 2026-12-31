/**
 * A guest's proposal under an id the campaign's source builds for its own
 * orders. Were it committed, the source's order would come later, under the
 * same id with other work, and be refused: a guest could keep themselves from
 * being removed. Real SQLite on a temp file, the socket binder, and the writers
 * themselves.
 */

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import { addCampaignDays } from '@/lib/campaign/campaignCalendar';
import { gmFundsInterventionIntent } from '@/lib/campaign/coop/coopGmIntervention';
import { reconcileCoopBattle } from '@/lib/campaign/coop/reconcileCoopBattle';
import { InMemoryCampaignEventStore } from '@/lib/campaign/sync/InMemoryCampaignEventStore';
import { CampaignGmArbiter } from '@/lib/multiplayer/server/CampaignGmArbiter';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { removeCampaignPlayer } from '@/lib/multiplayer/server/removeCampaignPlayer';
import { bindCampaignSessionParticipant } from '@/services/campaignPersistence/CampaignSessionParticipantStore';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import {
  callId,
  createJournalNative,
  eventTypes,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';
import { type IHolder, mintHolder, repairsSpend } from './campaignRouteFixture';
import { answerTo, joined, until } from './campaignRowSocketFixture';

const ID = 'campaign-source-ids';
const MATCH = `match-${ID}`;
const spend = repairsSpend(ID);
const REFUSED = {
  status: 'mechanically-rejected',
  code: 'INVALID_CAMPAIGN_INTENT',
  reason: 'malformed-intent',
};

let gm: IHolder;
let guest: IHolder;

const db = () => getSQLiteService().getDatabase();

/** The keys the journal holds for intents of the campaign, as stored. */
const storedIds = (): unknown[] =>
  db()
    .prepare(
      `SELECT DISTINCT command_id FROM event_journal_events
        WHERE stream_id = ? AND command_id LIKE 'campaign-intent:%'`,
    )
    .pluck()
    .all(ID);

/** A proposal of the guest to spend 1 C-bill under `intentId`. */
const proposal = (intentId: string) => ({
  proposalId: `proposal-${intentId}`,
  campaignId: ID,
  proposingPlayerId: guest.playerId,
  ts: nowIso(),
  intent: spend(1, intentId),
});

/** The campaign with its live host, whose session has a guest connected. */
async function hosted(
  arbitrationMode: 'auto-approve' | 'host-review' = 'auto-approve',
) {
  const { record: created } = await createJournalNative(ID);
  const save = (envelope: SerializedCampaign) =>
    callId('PUT', ID, { envelope, baseVersion: envelope.version - 1 }, gm.wire);
  const shared = await save({
    ...created,
    version: created.version + 1,
    body: {
      ...created.body,
      coopSession: { mode: 'host', roomCode: 'ABC234', matchId: MATCH },
    },
  });
  const record = shared.json as unknown as SerializedCampaign;
  for (const [who, seat] of [
    [gm, 'gm'],
    [guest, 'player'],
  ] as const)
    bindCampaignSessionParticipant({
      campaignId: ID,
      sessionId: MATCH,
      participantId: who.playerId,
      seat,
      boundAt: '2026-12-31T00:00:00.000Z',
    });
  const entry = await getCampaignHostRegistry().register(MATCH, {
    campaignId: ID,
    hostPlayerId: gm.playerId,
    roomCode: 'ABC234',
    state: authoritativeStateFromSerializedCampaign(record),
    arbitrationMode,
  });
  const socket = await joined(MATCH, guest.playerId, 'guest');

  /** Sends a proposal and returns the server's decision on it. */
  async function propose(intentId: string): Promise<unknown> {
    const { proposalId, ...rest } = proposal(intentId);
    const decision = () =>
      socket.sent.find(
        (frame) =>
          frame.kind === 'CampaignDecision' && frame.proposalId === proposalId,
      ) as { result?: unknown } | undefined;
    socket.inbound({
      kind: 'CampaignProposal',
      matchId: MATCH,
      ts: nowIso(),
      playerId: guest.playerId,
      proposal: { proposalId, ...rest },
    });
    await until(() => decision() !== undefined);
    return decision()?.result;
  }

  return { entry, record, propose, save };
}

describe("a guest's proposal under an id of the source's own orders", () => {
  useTempCampaignDatabase('source-intent-ids-');

  beforeEach(async () => {
    gm = await mintHolder('source-ids-gm');
    guest = await mintHolder('source-ids-guest');
  });
  afterEach(() => _resetCampaignHostRegistry());

  it('does not keep the guest from being removed', async () => {
    const { propose } = await hosted();
    const intentId = `remove-participant-${guest.playerId}-${MATCH}`;
    const events = eventTypes(ID);

    const answer = await propose(intentId);
    expect(await removeCampaignPlayer(ID, guest.playerId)).toBe('removed');

    expect(answer).toMatchObject(REFUSED);
    expect(eventTypes(ID)).toEqual([...events, 'ParticipantRemoved']);
    expect(storedIds()).toEqual([`campaign-intent:${ID}:${intentId}`]);
  });

  it('does not keep the day from the guests of a campaign without a shared log', async () => {
    const { entry, record, propose, save } = await hosted();
    db()
      .prepare('DELETE FROM campaign_authority_migration WHERE campaign_id = ?')
      .run(ID);
    const { day } = entry.host.getState();
    const { currentDate } = record.body;
    const intentId = `host-advance-day-${ID}-${currentDate}`;

    const answer = await propose(intentId);
    const head = (await entry.host.getEventLog().nextSequence()) - 1;
    entry.syncSession.noteParticipantAcknowledged(guest.playerId, head);
    const saved = await save({
      ...record,
      version: record.version + 1,
      body: {
        ...record.body,
        currentDate: addCampaignDays(new Date(currentDate), 1).toISOString(),
      },
    });

    expect(saved.status).toBe(200);
    expect(entry.host.getState().day).toBe(day + 1);
    expect(answer).toMatchObject(REFUSED);
    expect(storedIds()).toEqual([`campaign-intent:${ID}:${intentId}`]);
  });

  it("does not take the place of the game master's correction", async () => {
    const { entry, propose } = await hosted();
    const { balance } = entry.host.getState();
    const intent = gmFundsInterventionIntent(
      { id: ID } as Parameters<typeof gmFundsInterventionIntent>[0],
      [
        {
          family: 'funds-transaction',
          interventionId: 'approval-1',
          publicSummary: 'Corrected',
          before: { balanceCents: 0 },
          after: { balanceCents: 250_000 },
        },
      ] as unknown as Parameters<typeof gmFundsInterventionIntent>[1],
    )!;

    const answer = await propose(intent.intentId);
    const page = await joined(MATCH, gm.playerId, 'host');
    page.inbound({
      kind: 'CampaignHostIntent',
      matchId: MATCH,
      ts: nowIso(),
      playerId: gm.playerId,
      intent,
    });

    expect((await answerTo(page, 0, intent.intentId)).kind).toBe('IntentAck');
    expect(entry.host.getState().balance).toBe(balance + 2_500);
    expect(answer).toMatchObject(REFUSED);
    expect(storedIds()).toEqual([
      `campaign-intent:${ID}:gm-intervention-approval-1`,
    ]);
  });

  it('does not keep the cost of a battle from the campaign', async () => {
    const store = new InMemoryCampaignEventStore();
    const host = new CampaignMatchHost({
      campaignId: ID,
      hostPlayerId: gm.playerId,
      eventStore: store,
      initialState: { ...createEmptyCampaignState(ID), balance: 1_000 },
    });
    await host.open();
    const arbiter = new CampaignGmArbiter(host, 'auto-approve');

    const answer = await arbiter.submitProposal(
      proposal('coop-recon-funds-battle-1'),
    );
    const settled = await reconcileCoopBattle(host, {
      campaignId: ID,
      matchId: 'battle-1',
      fundsDelta: -100,
      fundsReason: 'Repairs',
      salvageValue: 0,
      rosterChanges: [],
    });

    expect(settled.ok).toBe(true);
    expect(host.getState().balance).toBe(900);
    expect(answer).toMatchObject(REFUSED);
    expect(
      await store.getCommandReceipt(
        ID,
        `campaign-intent:${ID}:coop-recon-funds-battle-1`,
      ),
    ).not.toBeNull();
    arbiter.close();
  });

  it('never reaches the game master for review', async () => {
    const { entry, propose } = await hosted('host-review');
    expect(await propose('remove-participant-anybody')).toMatchObject(REFUSED);
    expect(entry.arbiter.getPendingProposals()).toEqual([]);
    expect(await propose('intent-SpendFunds-1')).toMatchObject({
      status: 'pending',
    });
  });

  it.each([
    'intent-SpendFunds-1767139200000-a1b2c3',
    'my-remove-participant-1',
    'Remove-Participant-1',
    'remove-participant',
  ])('is nothing the source would build: %s commits as sent', async (id) => {
    const { propose } = await hosted();
    expect(await propose(id)).toMatchObject({ status: 'committed' });
    expect(storedIds()).toEqual([`campaign-intent:${ID}:${id}`]);
  });

  it("leaves the host's page every id it sends", async () => {
    const { entry } = await hosted();
    const page = await joined(MATCH, gm.playerId, 'host');
    const ids = [
      'remove-participant-pid-mjtx3k2a',
      'host-advance-day-1',
      'gm-intervention-1',
      'coop-recon-funds-1',
      'coop-hire-offer-1',
    ];
    for (const id of ids) {
      page.inbound({
        kind: 'CampaignHostIntent',
        matchId: MATCH,
        ts: nowIso(),
        playerId: gm.playerId,
        intent: spend(1, id),
      });
      expect((await answerTo(page, 0, id)).kind).toBe('IntentAck');
    }
    expect(storedIds().sort()).toEqual(
      ids.map((id) => `campaign-intent:${ID}:${id}`).sort(),
    );
    expect(entry.arbiter.getPendingProposals()).toEqual([]);
  });
});
