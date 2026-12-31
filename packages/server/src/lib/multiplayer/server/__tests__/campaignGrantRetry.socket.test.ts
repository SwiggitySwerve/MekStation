/** Live grant delivery over the production binder, using a real journal and a virtual clock. */

import type { IDeliveryCursor } from '@/lib/multiplayer/server/delivery/IDeliveryEpochStore';

import {
  EVENT_TS,
  PARTICIPANT_PLAYER,
  REVOKED_AT,
  appendCampaignEvent,
  closeCampaignDeliveryHarness,
  fundsEvent,
  openCampaignDeliveryHarness,
} from '@/lib/campaign/delivery/__tests__/grantProjectionHarness';
import { readParticipantDeliveryCursor } from '@/lib/campaign/delivery/participantDeliveryCursor';
import { epochRequest } from '@/lib/campaign/delivery/projectCampaignStreamForGrant';
import * as grantTokens from '@/lib/campaign/grants/campaignGrantToken';
import {
  ControllableSocket,
  countReplicaRows,
} from '@/lib/campaign/replica/__tests__/replicaTestHarness';
import { CampaignReplicaSyncClient } from '@/lib/campaign/replica/CampaignReplicaSyncClient';
import { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import {
  MATCH_ID,
  ManualLiveSource,
  MockWireSocket,
  framesOf,
  grantJoinEnvelope,
  harnessGrantChannel,
  issueSignedGrant,
  leakScan,
  memoryHost,
  quietLogger,
  registryForHost,
} from './campaignGrantChannel.test-helpers';

jest.mock('@/lib/campaign/grants/campaignGrantToken', () => {
  const tokens = jest.requireActual<typeof grantTokens>(
    '@/lib/campaign/grants/campaignGrantToken',
  );
  return {
    ...tokens,
    verifyCampaignGrantToken: jest.fn(tokens.verifyCampaignGrantToken),
  };
});

const campaignId = 'campaign-retry';
const playerId = PARTICIPANT_PLAYER;

function deliveries(socket: MockWireSocket): number[][] {
  return framesOf(socket, 'CampaignGrantDelivery').map((f) =>
    f.items.map((item) => item.deliverySequence),
  );
}

describe('scoped grant retries', () => {
  let harness: Awaited<ReturnType<typeof openCampaignDeliveryHarness>>;
  let host: ReturnType<typeof memoryHost>;
  let live: ManualLiveSource;
  let issued: Awaited<ReturnType<typeof issueSignedGrant>>;
  let grantId: string;
  let seatRevoked: boolean;
  const sockets: MockWireSocket[] = [];
  const tick = (ms = 0) => jest.advanceTimersByTimeAsync(ms);

  beforeEach(async () => {
    harness = await openCampaignDeliveryHarness();
    host = memoryHost(campaignId);
    live = new ManualLiveSource();
    seatRevoked = false;
    issued = await issueSignedGrant(harness, {
      campaignId,
      participantId: playerId,
      scopes: ['campaign'],
    });
    grantId = issued.grant.grantId;
    await appendCampaignEvent(
      harness,
      fundsEvent(campaignId, 0, 'campaign', 'one'),
    );
    await appendCampaignEvent(
      harness,
      fundsEvent(campaignId, 1, 'gm', 'private-gm'),
    );
    await appendCampaignEvent(
      harness,
      fundsEvent(campaignId, 2, 'campaign', 'two'),
    );
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'setImmediate', 'clearImmediate'],
    });
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.close();
    jest.restoreAllMocks();
    jest.useRealTimers();
    host.close();
    await closeCampaignDeliveryHarness(harness);
  });

  async function bind(snapshot = false) {
    const socket = new MockWireSocket();
    sockets.push(socket);
    await bindCampaignSyncConnection({
      socket,
      matchId: MATCH_ID,
      verifiedPlayerId: playerId,
      registry: registryForHost(host, MATCH_ID),
      logger: quietLogger,
      membership: {
        isActive: () => !seatRevoked,
        isRevoked: () => seatRevoked,
        bind: () => ({ kind: 'already-bound' }),
        revoke: () => false,
      },
      grantChannel: {
        ...harnessGrantChannel(
          harness,
          snapshot ? 'snapshot-plus-tail' : 'full-stream',
        ),
        database: () => harness.db,
      },
      grantLiveSource: live,
    });
    return socket;
  }

  function join(socket: MockWireSocket, cursor: IDeliveryCursor | null = null) {
    socket.inbound(
      grantJoinEnvelope({
        campaignId,
        grantId,
        playerId,
        token: issued.token,
        cursor,
      }),
    );
  }

  /** Signature verification uses the native event loop, independently of virtual timers. */
  async function settleJoin() {
    await tick();
    const verification = jest
      .mocked(grantTokens.verifyCampaignGrantToken)
      .mock.results.at(-1);
    if (verification?.type !== 'return')
      throw new Error('expected a grant verification');
    await verification.value;
    await tick();
  }

  async function joined() {
    const socket = await bind();
    join(socket);
    await settleJoin();
    expect(deliveries(socket)).toEqual([[1, 2]]);
    return socket;
  }

  function epoch(socket: MockWireSocket) {
    return framesOf(socket, 'CampaignGrantDelivery')[0]!.deliveryEpochId;
  }

  async function ack(
    socket: MockWireSocket,
    ackedSequence: number,
    deliveryEpochId = epoch(socket),
  ) {
    socket.inbound({
      kind: 'CampaignGrantAck',
      matchId: MATCH_ID,
      ts: EVENT_TS,
      playerId,
      campaignId,
      grantId,
      deliveryEpochId,
      ackedSequence,
    });
    await tick();
  }

  function stored() {
    return readParticipantDeliveryCursor(harness.db, {
      campaignId,
      grantId,
      participantId: playerId,
    });
  }

  it('recovers a dropped page and a lost reply, applies each item once and stays live while caught up', async () => {
    const source = await bind();
    const replica = new ControllableSocket();
    const store = new SQLiteCampaignReplicaStore(harness.db, () => EVENT_TS);
    const client = new CampaignReplicaSyncClient({
      url: 'ws://source.invalid/socket',
      matchId: MATCH_ID,
      campaignId,
      grantId,
      playerId,
      token: issued.token,
      store,
      socketFactory: () => replica,
      nowIso: () => EVENT_TS,
    });
    const send = source.send.bind(source);
    let dropPage = true;
    source.send = (data) => {
      send(data);
      if (dropPage) {
        dropPage = false;
        return;
      }
      replica.emit('message', data);
    };
    let dropAck = true;
    replica.send = (data) => {
      if (dropAck && JSON.parse(data).kind === 'CampaignGrantAck') {
        dropAck = false;
        return;
      }
      source.inbound(data);
    };
    await client.connect();
    replica.emit('open');
    await settleJoin();
    expect(deliveries(source)).toEqual([[1, 2]]);
    await appendCampaignEvent(
      harness,
      fundsEvent(campaignId, 3, 'campaign', 'three'),
    );
    for (let i = 0; i < 50; i++) live.wake();
    await tick(999);
    expect(deliveries(source)).toEqual([[1, 2]]);
    expect(countReplicaRows(campaignId, grantId)).toBe(0);
    await tick(1);
    expect(deliveries(source)).toEqual([
      [1, 2],
      [1, 2, 3],
    ]);
    expect(countReplicaRows(campaignId, grantId)).toBe(3);
    expect(stored()).toBeNull();
    await tick(2000);
    expect(deliveries(source)).toEqual([
      [1, 2],
      [1, 2, 3],
      [1, 2, 3],
    ]);
    expect(countReplicaRows(campaignId, grantId)).toBe(3);
    expect(stored()?.ackedSequence).toBe(3);
    await tick(120_000);
    expect(source.closes).toHaveLength(0);
    expect(deliveries(source)).toHaveLength(3);
    await appendCampaignEvent(
      harness,
      fundsEvent(campaignId, 4, 'campaign', 'four'),
    );
    live.wake();
    await tick();
    expect(deliveries(source).at(-1)).toEqual([4]);
    expect(stored()?.ackedSequence).toBe(4);
    expect(countReplicaRows(campaignId, grantId)).toBe(4);
    expect(leakScan(source.sent, ['private-gm'])).toEqual([]);
    client.disconnect();
  });

  it('uses only the slower socket’s own applied sequence even when its durable ACK is stale', async () => {
    const fast = await joined();
    const slow = await joined();
    await ack(fast, 2);
    await ack(slow, 1);
    expect(stored()?.ackedSequence).toBe(2);
    await tick(1000);
    expect(deliveries(fast)).toEqual([[1, 2]]);
    expect(deliveries(slow)).toEqual([[1, 2], [2]]);
    await ack(slow, 2);
    await tick(5000);
    expect(deliveries(slow)).toHaveLength(2);
  });

  it('rejects future and foreign ACKs, coalesces wakes, then flushes after a valid ACK', async () => {
    const slow = await joined();
    await appendCampaignEvent(
      harness,
      fundsEvent(campaignId, 3, 'campaign', 'three'),
    );
    const other = await bind();
    join(other);
    await settleJoin();
    expect(deliveries(other)).toEqual([[1, 2, 3]]);
    await ack(slow, 3);
    await ack(slow, 2, 'other-epoch');
    expect(stored()).toBeNull();
    live.wake();
    await tick();
    expect(deliveries(slow)).toEqual([[1, 2]]);
    await ack(slow, 2);
    expect(deliveries(slow)).toEqual([[1, 2], [3]]);
    await tick(1000);
    expect(deliveries(slow)).toEqual([[1, 2], [3], [3]]);
  });

  it('doubles retry delays to a cap, resets on progress and stops on disconnect', async () => {
    const socket = await joined();
    for (const delay of [1000, 2000, 4000, 8000, 16000, 30000, 30000]) {
      const before = deliveries(socket).length;
      await ack(socket, 0);
      await tick(delay - 1);
      expect(deliveries(socket)).toHaveLength(before);
      await tick(1);
      expect(deliveries(socket)).toHaveLength(before + 1);
    }
    await ack(socket, 1);
    await tick(1000);
    expect(deliveries(socket).at(-1)).toEqual([2]);
    socket.close();
    expect(live.listenerCount).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it('replaces a join on the same socket and resumes at the actual device cursor', async () => {
    const socket = await joined();
    join(socket, { deliveryEpochId: epoch(socket), afterSequence: 1 });
    await settleJoin();
    expect(live.listenerCount).toBe(1);
    expect(deliveries(socket)).toEqual([[1, 2], [2]]);
    await tick(1000);
    expect(deliveries(socket)).toEqual([[1, 2], [2], [2]]);
    await ack(socket, 2);
    await tick(3000);
    expect(deliveries(socket)).toHaveLength(3);
  });

  it('does not retire the replacement join when an earlier ACK finishes validation', async () => {
    const socket = await joined();
    const resolve = harness.resolver.resolve.bind(harness.resolver);
    let release!: () => void;
    const gate = new Promise<void>((resume) => {
      release = resume;
    });
    jest
      .spyOn(harness.resolver, 'resolve')
      .mockImplementationOnce(async (...args) => {
        await gate;
        return resolve(...args);
      });
    await ack(socket, 2);
    expect(stored()).toBeNull();
    join(socket);
    await settleJoin();
    expect(deliveries(socket)).toHaveLength(2);
    release();
    await tick(1000);
    expect(stored()?.ackedSequence).toBe(2);
    expect(deliveries(socket)).toEqual([
      [1, 2],
      [1, 2],
      [1, 2],
    ]);
  });

  it('sends one rebaseline and stops retrying after the delivery epoch changes', async () => {
    const socket = await joined();
    const stream = epochRequest(campaignId);
    harness.deliveryStore.bumpGeneration(
      campaignId,
      stream.streamType,
      stream.streamId,
    );
    await tick(1000);
    live.wake();
    await tick(5000);
    expect(framesOf(socket, 'CampaignGrantRebaseline')).toHaveLength(1);
    expect(deliveries(socket)).toEqual([[1, 2]]);
    expect(live.listenerCount).toBe(0);
    socket.close();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('does not attach a grant after a disconnect during token verification', async () => {
    const socket = await bind();
    join(socket);
    socket.close();
    await settleJoin();
    expect(live.listenerCount).toBe(0);
    expect(jest.getTimerCount()).toBe(0);
  });

  it.each(['grant', 'seat', 'disconnect', 'ack'] as const)(
    'checks %s again when a retry read is in flight',
    async (action) => {
      const socket = await joined();
      const read = harness.journal.readStream.bind(harness.journal);
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const spy = jest
        .spyOn(harness.journal, 'readStream')
        .mockImplementationOnce(async (request) => {
          const page = await read(request);
          await gate;
          return page;
        });
      await tick(1000);
      expect(spy).toHaveBeenCalledTimes(1);
      if (action === 'grant')
        harness.grantStore.revokeGrant(grantId, REVOKED_AT);
      if (action === 'seat') seatRevoked = true;
      if (action === 'disconnect') socket.close();
      if (action === 'ack') await ack(socket, 2);
      release();
      await tick(5000);
      expect(deliveries(socket)).toEqual([[1, 2]]);
      expect(live.listenerCount).toBe(action === 'ack' ? 1 : 0);
      if (action !== 'ack') expect(jest.getTimerCount()).toBe(0);
    },
  );

  it('recovers a lost snapshot from a fresh scoped stream and retires it on ACK', async () => {
    const socket = await bind(true);
    join(socket);
    await settleJoin();
    expect(
      framesOf(socket, 'CampaignGrantSnapshot')[0]?.asOfDeliverySequence,
    ).toBe(2);
    expect(deliveries(socket)).toEqual([[]]);
    await tick(1000);
    expect(deliveries(socket)).toEqual([[], [1, 2]]);
    await ack(socket, 2);
    await tick(5000);
    expect(deliveries(socket)).toHaveLength(2);
    expect(leakScan(socket.sent, ['private-gm'])).toEqual([]);
  });
});
