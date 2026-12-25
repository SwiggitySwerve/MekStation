/**
 * The co-op host's day advance against the real CampaignHostRegistry and
 * bindCampaignSyncConnection, with a joined guest one network hop away.
 *
 * The campaign record server is a fetch stub, as in
 * coopMutationPersistence.test.ts, that asks the live host as the item route
 * does (src/pages/api/campaigns/[id].ts).
 */

import { EventEmitter } from 'node:events';

import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import { liveDayAdvanceRefusal } from '@/api-routes/liveDayAdvance';
import { authoritativeStateFromSerializedCampaign } from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  type ICampaignSyncWebSocket,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { _resetCoopRuntimeSessions } from '@/lib/campaign/coop/coopRuntimeSession';
import { _resetDayPipeline } from '@/lib/campaign/dayPipeline';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { _resetBuiltinRegistration } from '@/lib/campaign/processors';
import { appendCampaignEvent } from '@/lib/campaign/sync/__tests__/appendCampaignEvent.test-helpers';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { CampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { useCampaignPersistenceStore } from '@/stores/campaign/useCampaignPersistenceStore';
import {
  resetCampaignStore,
  useCampaignStore,
} from '@/stores/campaign/useCampaignStore';
import { createHostCoopSession } from '@/types/campaign/CoopSession';

const ROOM_CODE = 'T6REAL';
const MATCH_ID = 'match-t6-real-host';
const HOST_PLAYER_ID = 'host-player';
const GUEST_PLAYER_ID = 'guest-player';
const DAY_MS = 24 * 60 * 60 * 1000;

class MockWireSocket extends EventEmitter implements IMatchSocket {
  readonly sent: IServerMessage[] = [];
  readyState = 1;

  send(data: string): void {
    this.sent.push(JSON.parse(data) as IServerMessage);
  }

  close(): void {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.emit('close');
  }

  inbound(message: Record<string, unknown>): void {
    this.emit('message', JSON.stringify(message));
  }
}

async function flushAsyncHandlers(): Promise<void> {
  for (let index = 0; index < 8; index += 1) {
    await Promise.resolve();
  }
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

interface IRecordServer {
  record: SerializedCampaign;
}

function installRecordServer(campaign: ICampaign): IRecordServer {
  const server: IRecordServer = {
    record: buildSerializedCampaign(campaign, 'server', 0),
  };
  jest.spyOn(global, 'fetch').mockImplementation(async (_input, init) => {
    const request = init as RequestInit | undefined;
    if ((request?.method ?? 'GET') !== 'PUT') {
      return jsonResponse(200, server.record);
    }
    const body = JSON.parse(String(request?.body)) as {
      readonly envelope: SerializedCampaign;
      readonly baseVersion: number;
    };
    if (body.baseVersion !== server.record.version) {
      return jsonResponse(409, server.record);
    }
    server.record = { ...body.envelope, version: server.record.version + 1 };
    return jsonResponse(200, server.record);
  });
  return server;
}

function resetWorld(): void {
  jest.restoreAllMocks();
  resetCampaignStore();
  _resetCoopRuntimeSessions();
  _resetCampaignSyncTransportsForTest();
  _resetDayPipeline();
  _resetBuiltinRegistration();
  useCampaignMirrorStore.getState().reset();
  useCampaignPersistenceStore.getState().reset();
}

/**
 * Nightly coop-campaign-two-browser-journey.spec.ts:260. A co-op host is
 * dirty (co-op campaigns never auto-save), so its advance saves first. That
 * save publishes a checkpoint to the joined guest, and the day's own save
 * follows before the guest's acknowledgement has arrived. The guest is the
 * real client transport, so its acknowledgements are the ones the convergence
 * gate gets in production.
 */
describe('a dirty co-op host advances the day with a joined guest', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it("commits the day saved right after the pre-save's checkpoint", async () => {
    const store = useCampaignStore();
    store.getState().createCampaign('T6 Pre-save', 'mercenary', undefined, {
      coopSession: createHostCoopSession(ROOM_CODE, MATCH_ID),
    });
    const created = store.getState().campaign!;
    const campaign = {
      ...created,
      currentDate: new Date('3025-07-08T00:00:00.000Z'),
      campaignStartDate: new Date('3025-07-01T00:00:00.000Z'),
    };
    store.setState({ campaign });
    const server = installRecordServer(campaign);
    await useCampaignPersistenceStore.getState().saveCampaign();

    const registry = new CampaignHostRegistry();
    const entry = await registry.register(MATCH_ID, {
      campaignId: campaign.id,
      hostPlayerId: HOST_PLAYER_ID,
      roomCode: ROOM_CODE,
      state: {
        campaignId: campaign.id,
        day: 7,
        balance: campaign.finances.balance.amount,
        rosterUnits: {},
        pilots: {},
        contracts: {},
        factionStanding: {},
        salvagePool: 0,
      },
    });

    // Every network leg below is one macrotask hop. The route publishes the
    // checkpoint to the guest before it answers the PUT, so the guest's
    // acknowledgement has the same number of hops to make as the host's next
    // save, and leaves first.
    const hop = (): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve));

    // From here a PUT is the live host's save: the record moves, and the
    // checkpoint the route's journal save appends is folded and published.
    const refusals: unknown[] = [];
    const recordPut = jest.mocked(global.fetch).getMockImplementation()!;
    jest.mocked(global.fetch).mockImplementation(async (input, init) => {
      if ((init?.method ?? 'GET') !== 'PUT') return recordPut(input, init);
      const { envelope } = JSON.parse(String(init?.body)) as {
        readonly envelope: SerializedCampaign;
      };
      await hop();
      const refusal = await liveDayAdvanceRefusal(
        entry,
        server.record.body,
        envelope.body,
      );
      refusals.push(refusal);
      if (refusal) return jsonResponse(403, { kind: 'refused', ...refusal });
      const saved = await entry.host.adoptSavedCheckpoint(async () => {
        const response = await recordPut(input, init);
        const log = entry.host.getEventLog();
        const sequence = await log.nextSequence();
        await appendCampaignEvent(log['store'], campaign.id, {
          type: 'CampaignSnapshotPublished',
          sequence,
          campaignId: campaign.id,
          ts: new Date().toISOString(),
          authorPlayerId: 'system',
          scope: 'campaign',
          payload: {
            state: authoritativeStateFromSerializedCampaign(server.record),
            revision: sequence,
          },
        } as never);
        return response;
      });
      await hop();
      return saved;
    });

    const hostSocket = new MockWireSocket();
    const guestSocket = new MockWireSocket();
    for (const [socket, playerId] of [
      [hostSocket, HOST_PLAYER_ID],
      [guestSocket, GUEST_PLAYER_ID],
    ] as const) {
      await bindCampaignSyncConnection({
        socket,
        registry,
        matchId: MATCH_ID,
        verifiedPlayerId: playerId,
        replicaStore: null,
      });
      socket.inbound({
        kind: 'CampaignJoin',
        matchId: MATCH_ID,
        ts: new Date().toISOString(),
        playerId,
        role: playerId === HOST_PLAYER_ID ? 'host' : 'guest',
        roomCode: ROOM_CODE,
      });
    }
    await flushAsyncHandlers();

    // The guest's browser: the real transport, its socket one hop from the
    // server's in both directions.
    let guestClientSocket: ICampaignSyncWebSocket | null = null;
    connectCampaignSyncTransport({
      matchId: MATCH_ID,
      role: 'guest',
      playerId: GUEST_PLAYER_ID,
      wireToken: 'guest-wire-token',
      roomCode: ROOM_CODE,
      socketFactory: () => {
        guestClientSocket = {
          readyState: 1,
          onopen: null,
          onmessage: null,
          onerror: null,
          onclose: null,
          send: (data: string) =>
            void setTimeout(() => guestSocket.emit('message', data)),
          close: () => undefined,
        };
        return guestClientSocket;
      },
    });
    const guestSend = guestSocket.send.bind(guestSocket);
    guestSocket.send = (data: string) => {
      guestSend(data);
      setTimeout(() => guestClientSocket?.onmessage?.({ data }));
    };

    useCampaignPersistenceStore.getState().markDirty();
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
    const hostDayBefore = entry.host.getState().day;

    const report = await Promise.resolve(store.getState().advanceDay());

    // The unsaved changes, then the day.
    expect(refusals).toEqual([undefined, undefined]);
    expect(report).not.toBeNull();
    expect(entry.host.getState().day).toBe(hostDayBefore + 1);
    expect(Date.parse(server.record.body.currentDate)).toBe(
      campaign.currentDate.getTime() + DAY_MS,
    );

    registry._reset();
  });
});
