/**
 * T6 against the real co-op host: the day is computed before AdvanceDay is
 * sent, the real CampaignHostRegistry / bindCampaignSyncConnection commits it
 * once, and the computed day is saved at the version the host's commit
 * left the record at. No processor runs twice.
 *
 * A resend of the committed intent is never committed again, and the host
 * answers it by one of two paths, each proved by its own case:
 * - convergence gate: the guest has not acknowledged the commit's revision,
 *   so refuseUnconvergedProgression refuses the resend with an Error frame
 *   (CAMPAIGN_NOT_CONVERGED) carrying the intent id;
 * - receipt replay: the guest has acknowledged it, so applyHostIntent
 *   replays the resend from its receipt and sends no frame at all (B-1).
 * Neither answers with a commit, which is why T6 makes no retry promise.
 *
 * The campaign record server is a fetch stub, as in
 * coopMutationPersistence.test.ts. The host here has no SQLite record, so
 * its commit does not rewrite the stub's record (a snapshot-authority row);
 * the journal-native case emulates rewriteCampaignRecordAfterCommand by
 * moving the stub's record when the host's CampaignDayAdvanced goes out.
 */

import { EventEmitter } from 'node:events';

import type { IMatchSocket } from '@/lib/multiplayer/server/ServerMatchSocketTypes';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  _resetCampaignSyncTransportsForTest,
  connectCampaignSyncTransport,
  registerCampaignSyncTransport,
  type ICampaignSyncTransport,
  type ICampaignSyncWebSocket,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { _resetCoopRuntimeSessions } from '@/lib/campaign/coop/coopRuntimeSession';
import {
  DayPhase,
  getDayPipeline,
  _resetDayPipeline,
} from '@/lib/campaign/dayPipeline';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import {
  registerBuiltinProcessors,
  _resetBuiltinRegistration,
} from '@/lib/campaign/processors';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { CampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { PROGRESSION_ACK_WAIT_MS } from '@/lib/multiplayer/server/progressionAckWait';
import { useCampaignMirrorStore } from '@/lib/p2p/campaignMirrorStore';
import { campaignDayStores } from '@/stores/campaign/campaignDayStores';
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

const isDayAdvanced = (message: IServerMessage): boolean =>
  message.kind === 'CampaignEvent' &&
  (message.event as { type?: unknown } | undefined)?.type ===
    'CampaignDayAdvanced';

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

interface IRecordServer {
  record: SerializedCampaign;
  readonly putBaseVersions: number[];
}

function installRecordServer(campaign: ICampaign): IRecordServer {
  const server: IRecordServer = {
    record: buildSerializedCampaign(campaign, 'server', 0),
    putBaseVersions: [],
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
    server.putBaseVersions.push(body.baseVersion);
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

describe('T6 compute-first against the real co-op host', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it.each([
    [
      'snapshot-authority, resend refused by the convergence gate',
      false,
      'convergence-gate',
    ],
    [
      'journal-native (record rewrite emulated), resend refused by the convergence gate',
      true,
      'convergence-gate',
    ],
    [
      'snapshot-authority, resend replayed from the receipt',
      false,
      'receipt-replay',
    ],
    [
      'journal-native (record rewrite emulated), resend replayed from the receipt',
      true,
      'receipt-replay',
    ],
  ] as const)(
    '%s: computed before the send, one AdvanceDay committed, saved at the host version, no processor twice',
    async (_name, journalNative, resendPath) => {
      const store = useCampaignStore();
      store.getState().createCampaign('T6 Real Host', 'mercenary', undefined, {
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
      const savedVersion = useCampaignPersistenceStore.getState().baseVersion;
      expect(savedVersion).toBe(1);

      // The day: one processor that counts its runs.
      const trail: string[] = [];
      registerBuiltinProcessors(campaignDayStores);
      const pipeline = getDayPipeline();
      pipeline.getProcessors().forEach((p) => pipeline.unregister(p.id));
      pipeline.register({
        id: 't6-real-host-day',
        phase: DayPhase.PERSONNEL,
        displayName: 'T6 real host day',
        process(dayCampaign, date) {
          trail.push(`compute ${date.toISOString()}`);
          return { campaign: dayCampaign, events: [] };
        },
      });

      // The real host.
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

      // The host socket's frames reach the transport, as the real transport
      // delivers them. In the journal-native case the record moves when the
      // host's commit goes out, as its SQLite rewrite would.
      const frameHandlers = new Set<(message: IServerMessage) => void>();
      const hostSend = hostSocket.send.bind(hostSocket);
      hostSocket.send = (data: string) => {
        const message = JSON.parse(data) as IServerMessage;
        if (journalNative && isDayAdvanced(message)) {
          server.record = {
            ...server.record,
            version: server.record.version + 1,
            body: {
              ...server.record.body,
              currentDate: new Date(
                Date.parse(server.record.body.currentDate) + DAY_MS,
              ).toISOString(),
            },
          };
        }
        hostSend(data);
        frameHandlers.forEach((handler) => handler(message));
      };
      let lastIntent: Record<string, unknown> | null = null;
      const transport = {
        matchId: MATCH_ID,
        playerId: HOST_PLAYER_ID,
        role: 'host',
        sendProposal: jest.fn(),
        sendDecision: jest.fn(),
        sendParticipation: jest.fn(),
        sendHostIntent: (intent: Record<string, unknown>) => {
          trail.push(`send ${String(intent.kind)}`);
          lastIntent = intent;
          hostSocket.inbound({
            kind: 'CampaignHostIntent',
            matchId: MATCH_ID,
            ts: new Date().toISOString(),
            playerId: HOST_PLAYER_ID,
            intent,
          });
        },
        onFrame: (handler: (message: IServerMessage) => void) => {
          frameHandlers.add(handler);
          return () => frameHandlers.delete(handler);
        },
        onError: jest.fn(() => () => undefined),
        close: jest.fn(),
        lastSeq: jest.fn(() => -1),
      } as unknown as ICampaignSyncTransport;
      const unregister = registerCampaignSyncTransport(transport);
      const hostDayBefore = entry.host.getState().day;

      const report = await Promise.resolve(store.getState().advanceDay());

      expect(report).not.toBeNull();
      // Computed before the send; one AdvanceDay; the processor ran once.
      expect(trail).toEqual([
        `compute ${campaign.currentDate.toISOString()}`,
        'send AdvanceDay',
      ]);
      expect(entry.host.getState().day).toBe(hostDayBefore + 1);
      expect(hostSocket.sent.filter(isDayAdvanced)).toHaveLength(1);
      // Saved at the version the host's commit left the record at.
      const hostVersion = journalNative ? savedVersion + 1 : savedVersion;
      expect(server.putBaseVersions.at(-1)).toBe(hostVersion);
      expect(server.record.version).toBe(hostVersion + 1);
      expect(Date.parse(server.record.body.currentDate)).toBe(
        campaign.currentDate.getTime() + DAY_MS,
      );
      expect(store.getState().campaign!.currentDate.getTime()).toBe(
        campaign.currentDate.getTime() + DAY_MS,
      );

      // The resend of the committed intent.
      if (resendPath === 'receipt-replay') {
        // The guest acknowledges the revision of the commit it applied, so
        // the convergence gate lets the resend through to the receipt.
        const applied = [...guestSocket.sent].reverse().find(isDayAdvanced) as
          | { readonly event: { readonly sequence: number } }
          | undefined;
        expect(applied).toBeDefined();
        guestSocket.inbound({
          kind: 'CampaignAck',
          matchId: MATCH_ID,
          ts: new Date().toISOString(),
          playerId: GUEST_PLAYER_ID,
          campaignId: campaign.id,
          revision: applied!.event.sequence,
        });
        await flushAsyncHandlers();
      }
      const before = hostSocket.sent.length;
      // The guest was handed the commit and has not acknowledged it, so the
      // gate holds the resend for that ack before refusing (2.3.45).
      if (resendPath === 'convergence-gate') {
        jest.useFakeTimers({
          doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'],
        });
      }
      transport.sendHostIntent(lastIntent as never);
      await flushAsyncHandlers();
      if (resendPath === 'convergence-gate') {
        jest.advanceTimersByTime(PROGRESSION_ACK_WAIT_MS);
        await flushAsyncHandlers();
        jest.useRealTimers();
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
      const answer = hostSocket.sent.slice(before);
      if (resendPath === 'convergence-gate') {
        // refuseUnconvergedProgression (bindCampaignSyncConnection).
        expect(answer).toEqual([
          expect.objectContaining({
            kind: 'Error',
            code: 'CAMPAIGN_NOT_CONVERGED',
            intentId: (lastIntent as unknown as { intentId: string }).intentId,
          }),
        ]);
      } else {
        // applyHostIntent's receipt replay: no answer frame at all (B-1).
        expect(answer).toEqual([]);
      }
      // Either way the day is not committed again.
      expect(hostSocket.sent.filter(isDayAdvanced)).toHaveLength(1);
      expect(entry.host.getState().day).toBe(hostDayBefore + 1);
      expect(trail.filter((step) => step.startsWith('compute'))).toHaveLength(
        1,
      );

      unregister();
      registry._reset();
    },
  );
});

/**
 * Nightly coop-campaign-two-browser-journey.spec.ts:260. A co-op host is
 * dirty (co-op campaigns never auto-save), so its advance saves first. On
 * the real server that PUT goes through the live host's
 * adoptSavedCheckpoint (src/pages/api/campaigns/[id].ts), which appends a
 * record checkpoint to the campaign log and publishes it to the joined
 * guest as a CampaignSnapshot frame (campaignEventWireFrame). The record
 * server here does the same, where the suite above stubs the PUT with no
 * live host behind it, and the guest is the real client transport, one
 * network hop away, so its acknowledgements are the ones the convergence
 * gate gets in production.
 */
describe('a dirty co-op host advances the day with a joined guest', () => {
  beforeEach(resetWorld);
  afterEach(resetWorld);

  it("commits the AdvanceDay sent right after the pre-save's checkpoint", async () => {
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
    // acknowledgement has the same number of hops to make as the host's
    // AdvanceDay, and leaves first.
    const hop = (): Promise<void> =>
      new Promise((resolve) => setTimeout(resolve));

    // From here a PUT is the live host's save: the record moves, and the
    // checkpoint the route's journal save appends is folded and published.
    const recordPut = jest.mocked(global.fetch).getMockImplementation()!;
    jest.mocked(global.fetch).mockImplementation(async (input, init) => {
      if ((init?.method ?? 'GET') !== 'PUT') return recordPut(input, init);
      const saved = await entry.host.adoptSavedCheckpoint(async () => {
        const response = await recordPut(input, init);
        const log = entry.host.getEventLog();
        const sequence = await log.nextSequence();
        await log.append({
          type: 'CampaignSnapshotPublished',
          sequence,
          campaignId: campaign.id,
          ts: new Date().toISOString(),
          authorPlayerId: 'system',
          scope: 'campaign',
          payload: { state: entry.host.getState(), revision: sequence },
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
    // server's in both directions. Connected before the host's transport is
    // registered, which takes the shared active slot for the match (the two
    // browsers share one module registry here).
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

    const frameHandlers = new Set<(message: IServerMessage) => void>();
    const hostSend = hostSocket.send.bind(hostSocket);
    hostSocket.send = (data: string) => {
      const message = JSON.parse(data) as IServerMessage;
      // The journal-native record rewrite of the AdvanceDay commit.
      if (isDayAdvanced(message)) {
        server.record = {
          ...server.record,
          version: server.record.version + 1,
          body: {
            ...server.record.body,
            currentDate: new Date(
              Date.parse(server.record.body.currentDate) + DAY_MS,
            ).toISOString(),
          },
        };
      }
      hostSend(data);
      frameHandlers.forEach((handler) => handler(message));
    };
    const transport = {
      matchId: MATCH_ID,
      playerId: HOST_PLAYER_ID,
      role: 'host',
      sendProposal: jest.fn(),
      sendDecision: jest.fn(),
      sendParticipation: jest.fn(),
      sendHostIntent: (intent: Record<string, unknown>) =>
        void hop().then(() =>
          hostSocket.inbound({
            kind: 'CampaignHostIntent',
            matchId: MATCH_ID,
            ts: new Date().toISOString(),
            playerId: HOST_PLAYER_ID,
            intent,
          }),
        ),
      onFrame: (handler: (message: IServerMessage) => void) => {
        frameHandlers.add(handler);
        return () => frameHandlers.delete(handler);
      },
      onError: jest.fn(() => () => undefined),
      close: jest.fn(),
      lastSeq: jest.fn(() => -1),
    } as unknown as ICampaignSyncTransport;
    const unregister = registerCampaignSyncTransport(transport);

    useCampaignPersistenceStore.getState().markDirty();
    expect(useCampaignPersistenceStore.getState().dirty).toBe(true);
    const hostDayBefore = entry.host.getState().day;

    const report = await Promise.resolve(store.getState().advanceDay());

    expect(
      hostSocket.sent.filter(
        (message) =>
          message.kind === 'Error' && message.code === 'CAMPAIGN_NOT_CONVERGED',
      ),
    ).toEqual([]);
    expect(report).not.toBeNull();
    expect(entry.host.getState().day).toBe(hostDayBefore + 1);
    expect(hostSocket.sent.filter(isDayAdvanced)).toHaveLength(1);
    expect(Date.parse(server.record.body.currentDate)).toBe(
      campaign.currentDate.getTime() + DAY_MS,
    );

    unregister();
    registry._reset();
  });
});
