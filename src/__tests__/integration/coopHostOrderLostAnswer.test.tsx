/**
 * A co-op host's order that the server carries out while its answer is lost on
 * the way back. The pages, the connection, the socket binder, the campaign
 * host and its SQLite journal are real; only the wire between them is a fake,
 * which can lose what the server sends and then break.
 */

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import React from 'react';

import type { ICampaignSyncWebSocket } from '@/lib/campaign/coop/campaignSyncTransport';
import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type { ICampaignHostRegistryEntry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  createJournalNative,
  eventTypes,
  fixtureContract,
  fixtureOffer,
  replayed,
  storedRow,
  useTempCampaignDatabase,
} from '@/__tests__/api/campaigns/campaignJournalEffectsFixture';
import {
  RowSocket,
  until,
} from '@/__tests__/api/campaigns/campaignRowSocketFixture';
import {
  previewCorrection,
  withCharge,
} from '@/components/campaign/gm/__tests__/gmLedger.test-support';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { rememberHostedCoopMatch } from '@/lib/campaign/coop/coopCampaignAuthTokenStore';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import ContractMarketPage from '@/pages/gameplay/campaigns/[id]/contract-market';
import GmLedgerPage from '@/pages/gameplay/campaigns/[id]/gm-ledger';
import HiringPage from '@/pages/gameplay/campaigns/[id]/hiring';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  deserializeCampaignRecord,
  useCampaignPersistenceStore,
} from '@/stores/campaign/useCampaignPersistenceStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { encodeTokenForWire } from '@/types/multiplayer/Player';

let mockCampaign: ICampaign;
jest.mock('@/pages-modules/gameplay/campaigns/campaignPageShell', () => ({
  ...jest.requireActual('@/pages-modules/gameplay/campaigns/campaignPageShell'),
  useCampaignPageShell: () => ({
    campaign: mockCampaign,
    breadcrumbs: [],
    isClient: true,
    isLoadingCampaign: false,
    store: {
      getState: () => ({
        updateCampaign: jest.fn(),
        dayAdvanceInFlight: false,
      }),
    },
  }),
  renderPendingCampaignPage: () => null,
  getLoadedCampaign: () => mockCampaign,
  CampaignPageFrameFromShell: ({ children }: { children: React.ReactNode }) => (
    <>{children}</>
  ),
}));

const MATCH_ID = 'match-lost-answer';
const HOST = 'pid_host';
const STEPS = { pay: 7, support: 5, transport: 7, salvage: 9, command: 7 };
const CONTRACT = {
  ...fixtureContract('contract-lost', 'faction-lost'),
  terms: {
    offered: STEPS,
    agreed: STEPS,
    fullPay: 1_000_000,
    journeyPay: 500_000,
  },
};
const RECRUIT = fixtureOffer('recruit-lost', 'Ada Quill');

/** Every frame the page sent, and every frame the server wrote for it. */
let fromPage: Record<string, unknown>[];
let fromServer: IServerMessage[];
/**
 * What is lost: nothing, what the server writes (its ack breaks the wire, or
 * nothing does), or the order itself, which breaks the wire too.
 */
let losing: null | 'answers' | 'answers in silence' | 'orders';
/** While set, no new connection opens. */
let isOffline: boolean;
let breaks: number;

function wire(): ICampaignSyncWebSocket {
  const server = new RowSocket();
  const client: ICampaignSyncWebSocket = {
    readyState: 0,
    onopen: null,
    onmessage: null,
    onerror: null,
    onclose: null,
    send: (data) => {
      const frame = JSON.parse(data) as Record<string, unknown>;
      fromPage.push(frame);
      if (losing === 'orders' && frame.kind === 'CampaignHostIntent') {
        breaks += 1;
        // A socket never closes before its send has returned.
        queueMicrotask(client.close);
        return;
      }
      server.inbound(frame);
    },
    close: () => {
      if (client.readyState === 3) return;
      client.readyState = 3;
      server.close();
      client.onclose?.({});
    },
  };
  server.send = (data) => {
    const frame = JSON.parse(data) as IServerMessage;
    fromServer.push(frame);
    if (!losing) client.onmessage?.({ data });
    else if (frame.kind === 'IntentAck' && losing === 'answers') {
      breaks += 1;
      client.close();
    }
  };
  if (isOffline) {
    queueMicrotask(client.close);
    return client;
  }
  void bindCampaignSyncConnection({
    socket: server,
    matchId: MATCH_ID,
    verifiedPlayerId: HOST,
    logger: { error: jest.fn(), log: jest.fn(), warn: jest.fn() },
    grantChannel: null,
  }).then(() => {
    client.readyState = 1;
    client.onopen?.({});
  });
  return client;
}

/** The campaign as the host's page has it, with a charge to correct. */
const pageCampaign = (campaign: ICampaign): ICampaign => ({
  ...withCharge(campaign),
  coopSession: createHostCoopSession('ABC234', MATCH_ID),
});

/** Waits inside act until `ready()` holds, and fails when it never does. */
async function waitUntil(ready: () => boolean): Promise<void> {
  await act(async () => until(ready));
  expect(ready()).toBe(true);
}

const intents = () =>
  fromPage
    .filter(({ kind }) => kind === 'CampaignHostIntent')
    .map(({ intent }) => intent);
const snapshots = () =>
  fromServer.filter(({ kind }) => kind === 'CampaignSnapshot').length;

describe("a co-op host's order whose answer is lost", () => {
  useTempCampaignDatabase('lost-answer-');
  let entry: ICampaignHostRegistryEntry;
  let reads: jest.Mock;

  async function openPage(id: string, Page: () => React.ReactElement) {
    fromPage = [];
    fromServer = [];
    losing = null;
    isOffline = false;
    breaks = 0;
    localStorage.clear();
    rememberHostedCoopMatch(MATCH_ID, HOST);
    reads = jest.fn(async () => true);
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: reads,
    } as never);
    const { record } = await createJournalNative(id, {
      contractMarket: { offers: [CONTRACT], declinedOfferIds: [] },
      personnelMarket: [RECRUIT],
    });
    mockCampaign = pageCampaign(deserializeCampaignRecord(record));
    entry = await getCampaignHostRegistry().register(MATCH_ID, {
      campaignId: id,
      hostPlayerId: HOST,
      roomCode: 'ABC234',
      state: authoritativeStateFromSerializedCampaign(record),
    });
    await connect(id);
    render(<Page />);
  }

  async function connect(id: string): Promise<void> {
    const heard = snapshots();
    connectCampaignSyncTransport({
      expectedCampaignId: id,
      matchId: MATCH_ID,
      role: 'host',
      playerId: HOST,
      wireToken: encodeTokenForWire({
        playerId: HOST,
        issuedAt: '2026-01-01T00:00:00.000Z',
        expiresAt: '2999-01-01T00:00:00.000Z',
        publicKey: 'key',
        signature: 'signature',
      }),
      socketFactory: wire,
    });
    await waitUntil(() => snapshots() > heard);
  }

  afterEach(() => {
    _resetCampaignSyncTransportsForTest();
    _resetCampaignHostRegistry();
  });

  it.each([
    {
      order: 'Accept',
      Page: ContractMarketPage,
      button: `offer-accept-${CONTRACT.id}`,
      event: 'ContractAccepted',
      // Transport step 7 pays half of the journey at signing.
      money: 250_000,
      maybe: /this contract may already be accepted/,
      no: /did not accept/,
    },
    {
      order: 'Hire',
      Page: HiringPage,
      button: `candidate-hire-${RECRUIT.id}`,
      event: 'PilotHired',
      money: -RECRUIT.hireCost,
      maybe: /this recruit may already be hired/,
      no: /did not hire/,
    },
  ])(
    '$order was carried out once, and pressing it again is answered by the ack alone',
    async ({ order, Page, button, event, money, maybe, no }) => {
      const id = `lost-${order.toLowerCase()}`;
      await openPage(id, Page);
      const before = entry.host.getState().balance;
      const press = () => fireEvent.click(screen.getByTestId(button));

      losing = 'answers';
      press();
      await waitUntil(() => breaks === 1);
      // The server did it, and the page cannot know.
      expect(eventTypes(id).filter((type) => type === event)).toHaveLength(1);
      expect(entry.host.getState().balance).toBe(before + money);
      expect(screen.queryByText(no)).not.toBeInTheDocument();
      expect(screen.getByText(maybe)).toBeInTheDocument();
      expect(reads).not.toHaveBeenCalled();

      losing = null;
      const joins = () =>
        fromPage.filter(({ kind }) => kind === 'CampaignJoin').length;
      window.dispatchEvent(new Event('online'));
      await waitUntil(() => joins() === 2);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 200)));
      const from = fromServer.length;
      const logged = eventTypes(id).length;
      press();
      await waitUntil(() => reads.mock.calls.length === 1);
      // A second event would have come before the ack, or soon after.
      await act(async () => new Promise((resolve) => setTimeout(resolve, 300)));

      expect(intents()).toHaveLength(2);
      expect(intents()[1]).toEqual(intents()[0]);
      expect(
        fromServer
          .slice(from)
          .map(({ kind }) => kind)
          .filter((kind) => kind !== 'Heartbeat'),
      ).toEqual(['IntentAck']);
      expect(eventTypes(id)).toHaveLength(logged);
      expect(entry.host.getState().balance).toBe(before + money);
      expect((await replayed(id)).balance).toBe(before + money);
      expect(storedRow(id).balance).toBe(before + money);
      expect(screen.queryByText(maybe)).not.toBeInTheDocument();
    },
    30_000,
  );

  const SUMMARY = 'Funds corrected by +2,500 C-bills.';
  const DELTA = 2_500;
  const SPENDS = 60;
  const approve = async () => {
    previewCorrection();
    await act(async () => {
      fireEvent.click(screen.getByTestId('gm-ledger-approve-btn'));
    });
  };
  const corrections = async () =>
    (await entry.host.getEventLog().getCampaignEvents(0)).filter(
      (event) =>
        event.type === 'FundsChanged' && event.payload.reason === SUMMARY,
    ).length;

  it('a correction that was saved, though the server cannot read its receipt, is paid once', async () => {
    const id = 'unread-correction';
    await openPage(id, GmLedgerPage);
    const before = entry.host.getState().balance;
    const { eventStore } = entry.host as unknown as {
      eventStore: Required<
        Pick<ICampaignEventStore, 'appendCommandBatch' | 'getCommandReceipt'>
      >;
    };
    const append = eventStore.appendCommandBatch;
    let unread: jest.SpyInstance | undefined;
    const save = jest
      .spyOn(eventStore, 'appendCommandBatch')
      .mockImplementationOnce(async (...batch) => {
        save.mockRestore();
        await append.apply(eventStore, batch);
        unread = jest
          .spyOn(eventStore, 'getCommandReceipt')
          .mockRejectedValue(new Error('disk'));
        throw new Error('disk');
      });
    const unconfirmed = () =>
      fromServer.filter(
        (frame) =>
          frame.kind === 'Error' && frame.reason === 'order-save-unconfirmed',
      ).length;

    await approve();
    await waitUntil(() => unconfirmed() === 1);
    expect(await corrections()).toBe(1);
    expect(entry.host.getState().balance).toBe(before + DELTA);
    const status = screen.getByTestId('gm-ledger-approval-status');
    expect(status).toHaveTextContent('Not confirmed by the co-op host.');
    // Another approval would be a second payment, and is not sent.
    await approve();
    expect(intents()).toHaveLength(1);

    unread?.mockRestore();
    const askAgain = screen.getByRole('button', { name: 'Send Again' });
    await act(async () => {
      fireEvent.click(askAgain);
    });
    await waitUntil(() => reads.mock.calls.length === 1);
    expect(intents()).toEqual([intents()[0], intents()[0]]);
    expect(await corrections()).toBe(1);
    expect((await replayed(id)).balance).toBe(before + DELTA);
    expect(storedRow(id).balance).toBe(before + DELTA);
    expect(screen.queryByTestId('unanswered-correction')).toBeNull();

    // An equal charge that is meant is a payment of its own.
    await approve();
    await waitUntil(() => reads.mock.calls.length === 2);
    expect(await corrections()).toBe(2);
    expect(storedRow(id).balance).toBe(before + 2 * DELTA);
  }, 30_000);

  it.each([
    { lost: 'answers', isReloaded: true, isLongAway: false },
    { lost: 'answers', isReloaded: false, isLongAway: true },
    { lost: 'answers', isReloaded: true, isLongAway: true },
    { lost: 'answers in silence', isReloaded: true, isLongAway: false },
    { lost: 'orders', isReloaded: true, isLongAway: false },
  ] as const)(
    'a correction is applied once ($lost lost, reloaded: $isReloaded, 60 events later: $isLongAway), and a new equal one again',
    async ({ lost, isReloaded, isLongAway }) => {
      const id = 'lost-correction';
      await openPage(id, GmLedgerPage);
      const before = entry.host.getState().balance;
      const spent = isLongAway ? SPENDS : 0;
      /** What the page shows once it has read the saved campaign again. */
      const savedRows = (): number => {
        const read = readCampaign(id);
        if (read.kind !== 'ok') throw new Error(read.kind);
        mockCampaign = pageCampaign(deserializeCampaignRecord(read.record));
        cleanup();
        render(<GmLedgerPage />);
        const log = screen.getByTestId('gm-ledger-player-log').textContent;
        return (log ?? '').split(SUMMARY).length - 1;
      };

      losing = lost;
      await approve();
      if (lost === 'answers in silence')
        await waitUntil(() =>
          fromServer.some(({ kind }) => kind === 'IntentAck'),
        );
      else await waitUntil(() => breaks === 1);
      isOffline = true;
      const isDone = lost !== 'orders';
      expect(await corrections()).toBe(isDone ? 1 : 0);
      if (isLongAway)
        for (let n = 0; n < SPENDS; n += 1)
          await entry.host.applyHostIntent({
            kind: 'SpendFunds',
            campaignId: id,
            intentId: `spend-${n}`,
            payload: { amount: 1, reason: 'Ammo' },
          });

      losing = null;
      isOffline = false;
      const heard = snapshots();
      if (isReloaded) {
        cleanup();
        _resetCampaignSyncTransportsForTest();
        await connect(id);
        render(<GmLedgerPage />);
      } else {
        await act(async () => {
          window.dispatchEvent(new Event('online'));
        });
        // Too far behind for the events themselves: a new baseline.
        await waitUntil(() => snapshots() > heard);
      }
      await act(async () => new Promise((resolve) => setTimeout(resolve, 200)));
      // Nothing went out by itself, and an equal approval does not either.
      expect(intents()).toHaveLength(1);
      await approve();
      expect(intents()).toHaveLength(1);
      expect(reads).not.toHaveBeenCalled();

      const from = fromServer.length;
      const askAgain = screen.getByRole('button', { name: 'Send Again' });
      await act(async () => {
        fireEvent.click(askAgain);
      });
      await waitUntil(() => reads.mock.calls.length === 1);
      await act(async () => new Promise((resolve) => setTimeout(resolve, 200)));
      expect(intents()).toHaveLength(2);
      expect(intents()[1]).toEqual(intents()[0]);
      const answers = fromServer
        .slice(from)
        .map(({ kind }) => kind)
        .filter((kind) => kind !== 'Heartbeat');
      expect(answers).toEqual(
        isDone ? ['IntentAck'] : ['CampaignEvent', 'IntentAck'],
      );
      expect(await corrections()).toBe(1);
      const once = before + DELTA - spent;
      expect(entry.host.getState().balance).toBe(once);
      expect((await replayed(id)).balance).toBe(once);
      expect(storedRow(id).balance).toBe(once);
      expect(screen.queryByTestId('unanswered-correction')).toBeNull();
      expect(savedRows()).toBe(1);

      await approve();
      await waitUntil(() => reads.mock.calls.length === 2);
      expect(await corrections()).toBe(2);
      expect(storedRow(id).balance).toBe(once + DELTA);
      expect(new Set(intents().map((one) => JSON.stringify(one))).size).toBe(2);
      expect(savedRows()).toBe(2);
    },
    30_000,
  );
});
