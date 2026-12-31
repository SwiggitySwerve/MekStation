/**
 * A co-op host's order that the server carries out while its answer is lost on
 * the way back. The pages, the connection, the socket binder, the campaign
 * host and its SQLite journal are real; only the wire between them is a fake,
 * which can lose what the server sends and then break.
 */

import { act, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { ICampaignSyncWebSocket } from '@/lib/campaign/coop/campaignSyncTransport';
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
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '@/lib/multiplayer/server/CampaignHostRegistry';
import ContractMarketPage from '@/pages/gameplay/campaigns/[id]/contract-market';
import HiringPage from '@/pages/gameplay/campaigns/[id]/hiring';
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
/** While set, what the server writes is lost, and its ack breaks the wire. */
let isLosing: boolean;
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
    if (!isLosing) client.onmessage?.({ data });
    else if (frame.kind === 'IntentAck') {
      breaks += 1;
      client.close();
    }
  };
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
    isLosing = false;
    breaks = 0;
    reads = jest.fn(async () => true);
    useCampaignPersistenceStore.setState({
      refreshAfterCommittedCommand: reads,
    } as never);
    const { record } = await createJournalNative(id, {
      contractMarket: { offers: [CONTRACT], declinedOfferIds: [] },
      personnelMarket: [RECRUIT],
    });
    mockCampaign = {
      ...deserializeCampaignRecord(record),
      coopSession: createHostCoopSession('ABC234', MATCH_ID),
    };
    entry = await getCampaignHostRegistry().register(MATCH_ID, {
      campaignId: id,
      hostPlayerId: HOST,
      roomCode: 'ABC234',
      state: authoritativeStateFromSerializedCampaign(record),
    });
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
    await waitUntil(() => snapshots() > 0);
    render(<Page />);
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

      isLosing = true;
      press();
      await waitUntil(() => breaks === 1);
      // The server did it, and the page cannot know.
      expect(eventTypes(id).filter((type) => type === event)).toHaveLength(1);
      expect(entry.host.getState().balance).toBe(before + money);
      expect(screen.queryByText(no)).not.toBeInTheDocument();
      expect(screen.getByText(maybe)).toBeInTheDocument();
      expect(reads).not.toHaveBeenCalled();

      isLosing = false;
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
});
