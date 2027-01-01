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
import {
  repeatCoopGmIntervention,
  sendCoopGmIntervention,
} from '@/lib/campaign/coop/coopGmIntervention';
import {
  NO_LIVE_HOST,
  type CoopHostAnswer,
} from '@/lib/campaign/coop/coopHostIntent';
import {
  sendCoopAcceptContract,
  sendCoopHireOffer,
} from '@/lib/campaign/coop/coopMarketCommands';
import {
  unansweredCorrections,
  type IUnansweredCorrection,
} from '@/lib/campaign/coop/unansweredCorrections';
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
afterEach(() => {
  jest.restoreAllMocks();
  _resetCampaignSyncTransportsForTest();
  localStorage.clear();
});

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

  it.each([
    ['MATCH_PAUSED', 'campaign-paused-gm-absent'],
    ['CAMPAIGN_STALE_HEAD', 'lost-race'],
    ['INVALID_INTENT', 'not-saved'],
  ])('is refused by %s to its first send', async (code, reason) => {
    const { sent, frame } = silentHost();
    const answer = sendCoopAcceptContract(campaignOf(), OFFER);
    frame(refusal(sent[0]?.intentId, reason, code));
    expect(await now(answer)).toEqual({ kind: 'refused', reason });
  });

  it('is not refused while the server cannot tell if it saved it, however often', async () => {
    const host = silentHost();
    const { sent, frame, listening } = host;
    const unsaved = () =>
      frame(
        refusal(sent[0]?.intentId, 'order-save-unconfirmed', 'STORE_FAILURE'),
      );
    // The first answer comes before the send has even returned.
    const { sendHostIntent } = host.transport;
    host.transport.sendHostIntent = (intent) => {
      sendHostIntent(intent);
      if (sent.length === 1) unsaved();
    };
    expect(await now(sendCoopAcceptContract(campaignOf(), OFFER))).toEqual(
      UNCONFIRMED,
    );
    expect(listening()).toBe(0);

    const second = sendCoopAcceptContract(campaignOf(), OFFER);
    unsaved();
    expect(await now(second)).toEqual(UNCONFIRMED);

    const third = sendCoopAcceptContract(campaignOf(), OFFER);
    frame(intentAck(matchId, sent[0]?.intentId));
    expect(await now(third)).toEqual(ACCEPTED);
    expect(sent).toEqual([sent[0], sent[0], sent[0]]);
  });

  it('is unconfirmed when the connection closes for good, and nothing listens', async () => {
    const { end, listening } = silentHost();
    const answer = sendCoopAcceptContract(campaignOf(), OFFER);
    end();
    expect(await now(answer)).toEqual(UNCONFIRMED);
    expect(listening()).toBe(0);
  });

  it('is not listened to any more once its answer is lost', async () => {
    const { drop, listening } = silentHost();
    const accept = sendCoopAcceptContract(campaignOf(), OFFER);
    const funds = sendCoopGmIntervention(campaignOf(), correction('a'));
    drop();
    expect(await now(accept)).toEqual(UNCONFIRMED);
    expect(await now(funds)).toEqual(UNCONFIRMED);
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
});

describe('a funds correction', () => {
  const kept = (): IUnansweredCorrection[] =>
    unansweredCorrections('campaign-order');
  const send = (id: string) =>
    sendCoopGmIntervention(campaignOf(), correction(id));
  const repeat = (campaign = campaignOf()) =>
    repeatCoopGmIntervention(campaign, kept()[0]!);

  /** One correction whose answer was lost, and the host it went to. */
  async function lostCorrection() {
    const host = silentHost();
    const answer = send('a');
    host.drop();
    expect(await now(answer)).toEqual(UNCONFIRMED);
    return host;
  }

  /** `run` with this module loaded again, as another page has it. */
  async function onAnotherPage(
    run: (page: {
      list: typeof unansweredCorrections;
      send: typeof sendCoopGmIntervention;
      repeat: typeof repeatCoopGmIntervention;
      host: ReturnType<typeof createFakeHostTransport>;
    }) => Promise<void>,
  ): Promise<void> {
    await jest.isolateModulesAsync(async () => {
      const transports =
        await import('@/lib/campaign/coop/campaignSyncTransport');
      const orders = await import('@/lib/campaign/coop/coopGmIntervention');
      const store = await import('@/lib/campaign/coop/unansweredCorrections');
      const host = createFakeHostTransport(matchId, () => null);
      transports.registerCampaignSyncTransport(host.transport);
      await run({
        list: store.unansweredCorrections,
        send: orders.sendCoopGmIntervention,
        repeat: orders.repeatCoopGmIntervention,
        host,
      });
    });
  }

  it('is kept before it is sent, without a credential, until it is answered', async () => {
    const host = silentHost();
    let atSend: IUnansweredCorrection[] = [];
    const { sendHostIntent } = host.transport;
    host.transport.sendHostIntent = (intent) => {
      atSend = kept();
      sendHostIntent(intent);
    };
    const answer = send('a');
    expect(atSend).toEqual([
      {
        campaignId: 'campaign-order',
        intentId: 'gm-intervention-a',
        sent: { matchId, playerId: 'pid_host', intent: correction('a') },
      },
    ]);
    host.frame(intentAck(matchId, 'gm-intervention-a'));
    expect(await now(answer)).toEqual(ACCEPTED);
    expect(kept()).toEqual([]);
  });

  it('is refused by the page when it cannot be kept', async () => {
    const { sent } = silentHost();
    jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    expect(await now(send('a'))).toEqual({
      kind: 'refused',
      reason: 'no-room',
    });
    expect(sent).toEqual([]);
  });

  it('waits while an earlier one has no answer, equal to it or not', async () => {
    const { sent, listening } = await lostCorrection();
    const other = correction('c');
    const larger = {
      ...other,
      payload: { ...other.payload, deltaCBills: 9_000 },
    };
    for (const next of [correction('b'), larger])
      expect(await now(sendCoopGmIntervention(campaignOf(), next))).toEqual({
        kind: 'refused',
        reason: 'earlier-unanswered',
      });
    expect(sent).toHaveLength(1);
    expect(kept()).toHaveLength(1);
    expect(listening()).toBe(0);
  });

  it('gets its receipt from a page that opened later, and nothing goes out by itself', async () => {
    await lostCorrection();
    await onAnotherPage(
      async ({ list, send: sendThere, repeat: ask, host }) => {
        expect(host.sent).toEqual([]);
        expect(
          await now(sendThere(campaignOf(), correction('b'))),
        ).toMatchObject({ kind: 'refused' });
        const answer = ask(campaignOf(), list('campaign-order')[0]!);
        expect(host.sent).toEqual([correction('a')]);
        host.frame(intentAck(matchId, 'gm-intervention-a'));
        expect(await now(answer)).toEqual(ACCEPTED);
        expect(list('campaign-order')).toEqual([]);
        // Settled, so an equal one is a new correction.
        void sendThere(campaignOf(), correction('b'));
        expect(host.sent[1]).toEqual(correction('b'));
      },
    );
  });

  it('is not settled by an equal event, a stray answer or a refusal that did not look', async () => {
    const { frame } = await lostCorrection();
    const equal = {
      ...accepted('campaign-order'),
      event: {
        type: 'FundsChanged',
        sequence: 3,
        campaignId: 'campaign-order',
        ts: '2026-11-08T00:00:00.000Z',
        authorPlayerId: 'pid_host',
        scope: 'campaign',
        payload: { delta: 2_500, reason: 'Correction', balance: 2_500 },
      },
    } as unknown as IServerMessage;
    frame(equal);
    const answer = repeat();
    frame(equal);
    frame(intentAck(matchId, 'gm-intervention-b'));
    frame(intentAck('another-match', 'gm-intervention-a'));
    expect(await now(answer)).toBe('pending');
    frame(refusal('gm-intervention-a', 'campaign-paused', 'MATCH_PAUSED'));
    expect(await now(answer)).toEqual(UNCONFIRMED);
    expect(kept()).toHaveLength(1);
  });

  it('stays kept while the server cannot tell if it saved it', async () => {
    const { sent, frame } = silentHost();
    const unsaved = refusal(
      'gm-intervention-a',
      'order-save-unconfirmed',
      'STORE_FAILURE',
    );
    const answer = send('a');
    frame(unsaved);
    expect(await now(answer)).toEqual(UNCONFIRMED);
    const again = repeat();
    frame(unsaved);
    expect(await now(again)).toEqual(UNCONFIRMED);
    expect(kept()).toHaveLength(1);
    expect(sent).toEqual([correction('a'), correction('a')]);
  });

  it('is over when the server looked it up and refused it', async () => {
    const { frame } = await lostCorrection();
    const answer = repeat();
    frame(refusal('gm-intervention-a', 'insufficient-funds'));
    expect(await now(answer)).toEqual({
      kind: 'refused',
      reason: 'insufficient-funds',
    });
    expect(kept()).toEqual([]);
  });

  it.each([
    ['no connection', null],
    ['a guest seat', { role: 'guest' as const }],
    ["another player's host seat", { playerId: 'pid_other' }],
    ["another campaign's seat", { campaignId: 'another-campaign' }],
  ])('is not repeated on %s', async (_what, seat) => {
    await lostCorrection();
    _resetCampaignSyncTransportsForTest();
    const sent = seat ? silentHost(seat).sent : [];
    expect(await now(repeat())).toEqual(UNCONFIRMED);
    expect(sent).toEqual([]);
    expect(kept()).toHaveLength(1);
  });

  it('is not repeated in another match or for another campaign', async () => {
    await lostCorrection();
    const [correctionOfA] = kept();
    const other = silentHost({ campaignId: 'campaign-other' });
    expect(
      await now(
        repeatCoopGmIntervention(campaignOf('campaign-other'), correctionOfA!),
      ),
    ).toEqual(UNCONFIRMED);
    matchId = `${matchId}-later`;
    const later = silentHost();
    expect(await now(repeat())).toEqual(UNCONFIRMED);
    expect([...other.sent, ...later.sent]).toEqual([]);
  });

  it.each([
    ['cut short', (text: string) => text.slice(0, -9)],
    [
      'for another id',
      (text: string) => text.replace('vention-a', 'vention-z'),
    ],
    [
      'for another campaign',
      (text: string) => text.replace('campaign-order', 'campaign-x'),
    ],
    ['without its amount', (text: string) => text.replace('2500', 'null')],
    // The connection would refuse to send this one.
    ['without words', (text: string) => text.replace('Correction', ' ')],
  ])(
    'whose copy is %s is never sent, and still holds the next',
    async (_what, spoil) => {
      const { sent } = await lostCorrection();
      const key = Object.keys({ ...localStorage })[0]!;
      localStorage.setItem(key, spoil(localStorage.getItem(key)!));
      expect(kept()).toMatchObject([{ sent: null }]);
      expect(await now(repeat())).toEqual(UNCONFIRMED);
      expect(await now(send('b'))).toMatchObject({ kind: 'refused' });
      expect(sent).toHaveLength(1);
    },
  );
});
