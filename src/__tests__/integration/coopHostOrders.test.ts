/**
 * What the campaign host answered an order of its own page. Only an answer to
 * this very order counts, and a lost one is not a refusal.
 */

import type { ICampaignSyncTransport } from '@/lib/campaign/coop/campaignSyncTransport';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignApplyGmInterventionIntent } from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  _resetCampaignSyncTransportsForTest,
  registerCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { sendCoopGmIntervention } from '@/lib/campaign/coop/coopGmIntervention';
import {
  NO_LIVE_HOST,
  type CoopHostAnswer,
} from '@/lib/campaign/coop/coopHostIntent';
import {
  sendCoopAcceptContract,
  sendCoopHireOffer,
} from '@/lib/campaign/coop/coopMarketCommands';
import { createCampaign } from '@/types/campaign/Campaign';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

import {
  createFakeHostTransport,
  intentAck,
} from '../pages/gameplay/campaigns/coopCampaign.test-support';

const OFFER = { id: 'offer-1', name: 'Garrison', employerId: 'FS' };
const ACCEPTED = { kind: 'accepted' };
const UNCONFIRMED = { kind: 'unconfirmed' };

// Orders are kept by match, so each test has its own.
let matchId = '';
let matches = 0;
beforeEach(() => {
  matchId = `match-order-${(matches += 1)}`;
});
afterEach(_resetCampaignSyncTransportsForTest);

function campaignOf(id = 'campaign-order'): ICampaign {
  return {
    ...createCampaign('Order Co.', 'mercenary'),
    id,
    coopSession: createHostCoopSession('ABC234', matchId),
  };
}

/** A silent host whose seat is `seat`. */
function silentHost(seat: Partial<ICampaignSyncTransport> = {}) {
  const host = createFakeHostTransport(matchId, () => null);
  registerCampaignSyncTransport(Object.assign(host.transport, seat));
  return host;
}

/** What `answer` is by now. */
async function now(
  answer: Promise<CoopHostAnswer>,
): Promise<CoopHostAnswer | 'pending'> {
  await new Promise((resolve) => setTimeout(resolve));
  return Promise.race([answer, Promise.resolve('pending' as const)]);
}

const refusal = (
  intentId: unknown,
  reason: string,
  code = 'INVALID_INTENT',
): IServerMessage =>
  ({
    kind: 'Error',
    matchId,
    ts: '2026-11-08T00:00:00.000Z',
    code,
    reason,
    intentId,
  }) as IServerMessage;

const accepted = (campaignId: string, contractId = OFFER.id): IServerMessage =>
  ({
    kind: 'CampaignEvent',
    matchId,
    ts: '2026-11-08T00:00:00.000Z',
    event: {
      type: 'ContractAccepted',
      sequence: 2,
      campaignId,
      ts: '2026-11-08T00:00:00.000Z',
      authorPlayerId: 'pid_host',
      scope: 'campaign',
      payload: {
        contract: { contractId, name: 'Garrison', employerFactionId: 'FS' },
      },
    },
  }) as unknown as IServerMessage;

const correction = (id: string): ICampaignApplyGmInterventionIntent => ({
  kind: 'ApplyGmIntervention',
  campaignId: 'campaign-order',
  intentId: `gm-intervention-${id}`,
  payload: { interventionId: id, summary: 'Correction', deltaCBills: 2_500 },
});

describe('an order to the co-op host', () => {
  it('is accepted by the ack that names it, and then nothing listens', async () => {
    const { sent, frame, listening } = silentHost();
    const answer = sendCoopAcceptContract(campaignOf(), OFFER);
    frame(intentAck(matchId, sent[0]?.intentId));

    expect(await now(answer)).toEqual(ACCEPTED);
    expect(listening()).toBe(0);
  });

  it.each([
    ['ack of another order', () => intentAck(matchId, 'another')],
    ['ack from another match', (id: unknown) => intentAck('another-match', id)],
    ['refusal of another order', () => refusal('another', 'offer-expired')],
    ['refusal that names no order', () => refusal(undefined, 'campaign-x')],
    ['event of another campaign', () => accepted('another-campaign')],
    [
      'event from another match',
      () =>
        ({
          ...accepted('campaign-order'),
          matchId: 'another-match',
        }) as IServerMessage,
    ],
    [
      'event of another contract',
      () => accepted('campaign-order', 'another-offer'),
    ],
  ])('is not answered by the %s', async (_what, message) => {
    const { sent, frame } = silentHost();
    const answer = sendCoopAcceptContract(campaignOf(), OFFER);
    frame(message(sent[0]?.intentId));
    expect(await now(answer)).toBe('pending');

    frame(accepted('campaign-order'));
    expect(await now(answer)).toEqual(ACCEPTED);
  });

  it('tells a refusal from a lost answer', async () => {
    const { sent, frame, drop, listening } = silentHost();
    const refused = sendCoopAcceptContract(campaignOf(), OFFER);
    frame(refusal(sent[0]?.intentId, 'offer-expired'));
    expect(await now(refused)).toEqual({
      kind: 'refused',
      reason: 'offer-expired',
    });
    expect(listening()).toBe(0);

    const lost = sendCoopAcceptContract(campaignOf(), OFFER);
    drop();
    expect(await now(lost)).toEqual(UNCONFIRMED);
    // A refused order is over: this was a new one.
    expect(sent[1]?.intentId).not.toBe(sent[0]?.intentId);
  });

  it('is unconfirmed when the connection closes for good, and nothing listens', async () => {
    const { end, listening } = silentHost();
    const answer = sendCoopAcceptContract(campaignOf(), OFFER);
    end();
    expect(await now(answer)).toEqual(UNCONFIRMED);
    expect(listening()).toBe(0);
  });

  it('listens on after a loss only for a correction, until the connection closes', async () => {
    const { drop, end, listening } = silentHost();
    const accept = sendCoopAcceptContract(campaignOf(), OFFER);
    drop();
    expect(await now(accept)).toEqual(UNCONFIRMED);
    expect(listening()).toBe(0);
    const funds = sendCoopGmIntervention(campaignOf(), correction('a'));
    drop();
    expect(await now(funds)).toEqual(UNCONFIRMED);
    expect(listening()).toBeGreaterThan(0);
    end();
    expect(listening()).toBe(0);
  });

  it('is refused when it never left the page', async () => {
    const host = silentHost();
    host.transport.sendHostIntent = () => host.drop();
    expect(
      await now(sendCoopAcceptContract(campaignOf(), OFFER)),
    ).toMatchObject({ kind: 'refused' });
    host.transport.sendHostIntent = () => {
      throw new Error('socket gone');
    };
    expect(await now(sendCoopAcceptContract(campaignOf(), OFFER))).toEqual({
      kind: 'refused',
      reason: 'socket gone',
    });
    expect(host.listening()).toBe(0);
  });

  it('is sent again as it was on a new connection, however often', async () => {
    const first = silentHost();
    const lost = sendCoopAcceptContract(campaignOf(), OFFER);
    first.drop();
    await now(lost);
    const second = silentHost();
    const again = sendCoopAcceptContract(campaignOf(), OFFER);
    expect(second.sent).toEqual(first.sent);
    // The first connection is not listened to any more.
    expect(first.listening()).toBe(0);
    second.drop();
    await now(again);
    const last = sendCoopAcceptContract(campaignOf(), OFFER);
    expect(second.sent[1]).toEqual(first.sent[0]);
    second.frame(intentAck(matchId, first.sent[0]?.intentId));
    expect(await now(last)).toEqual(ACCEPTED);
    expect(second.listening()).toBe(0);
  });

  it('that is still open is one order for a page opened twice', async () => {
    const { sent, frame } = silentHost();
    const one = sendCoopAcceptContract(campaignOf(), OFFER);
    const two = sendCoopAcceptContract(campaignOf(), OFFER);
    expect(sent[1]).toEqual(sent[0]);
    // The second was turned away unread; the first is still being carried out.
    frame(refusal(sent[0]?.intentId, 'campaign-paused', 'MATCH_PAUSED'));
    expect([await now(one), await now(two)]).toEqual([
      UNCONFIRMED,
      UNCONFIRMED,
    ]);
  });

  it('is repeated also after the ledger showed it done', async () => {
    const { sent, frame, drop } = silentHost();
    const lost = sendCoopAcceptContract(campaignOf(), OFFER);
    drop();
    await now(lost);
    frame(accepted('campaign-order'));
    void sendCoopAcceptContract(campaignOf(), OFFER);
    expect(sent[1]).toEqual(sent[0]);
  });

  it('is not mixed up with another offer, kind or campaign', async () => {
    const { sent, drop } = silentHost();
    const lost = sendCoopAcceptContract(campaignOf(), OFFER);
    drop();
    await now(lost);
    void sendCoopAcceptContract(campaignOf(), { ...OFFER, id: 'offer-2' });
    void sendCoopHireOffer(campaignOf(), OFFER.id);
    void sendCoopAcceptContract(campaignOf('campaign-other'), OFFER);
    expect(new Set(sent.map(({ intentId }) => intentId)).size).toBe(4);
  });

  it.each([
    ["another campaign's host seat", { campaignId: 'another-campaign' }],
    ['a guest seat', { role: 'guest' as const }],
  ])('is not sent on %s', async (_what, seat) => {
    const { sent } = silentHost(seat);
    expect(await now(sendCoopAcceptContract(campaignOf(), OFFER))).toEqual({
      kind: 'refused',
      reason: NO_LIVE_HOST,
    });
    expect(sent).toEqual([]);
  });

  it('for funds repeats an unanswered correction, and only that', async () => {
    const { sent, frame, drop } = silentHost();
    const lost = sendCoopGmIntervention(campaignOf(), correction('a'));
    drop();
    expect(await now(lost)).toEqual(UNCONFIRMED);
    const again = sendCoopGmIntervention(campaignOf(), correction('b'));
    expect(sent[1]).toEqual(correction('a'));
    frame(intentAck(matchId, correction('a').intentId));
    expect(await now(again)).toEqual(ACCEPTED);
    void sendCoopGmIntervention(campaignOf(), correction('c'));
    expect(sent[2]).toEqual(correction('c'));
  });

  it('for funds of another amount is another order', async () => {
    const { sent, drop } = silentHost();
    const lost = sendCoopGmIntervention(campaignOf(), correction('a'));
    drop();
    await now(lost);
    const { payload, ...rest } = correction('b');
    const smaller = { ...rest, payload: { ...payload, deltaCBills: 1_000 } };
    void sendCoopGmIntervention(campaignOf(), smaller);
    expect(sent[1]).toEqual(smaller);
  });

  it('for funds repeated on a new connection leaves the old one alone', async () => {
    const first = silentHost();
    const lost = sendCoopGmIntervention(campaignOf(), correction('a'));
    first.drop();
    await now(lost);
    const second = silentHost();
    void sendCoopGmIntervention(campaignOf(), correction('b'));
    expect(second.sent).toEqual([correction('a')]);
    expect(first.listening()).toBe(0);
  });
});
