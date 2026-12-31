/**
 * The consuming device's sync client (design D6, needed by task 4.5).
 *
 * Proven here against a fake socket so the behaviour is pinned without
 * a live server; the two-process e2e then proves the same path over a
 * real one. What matters is not that it receives - it is what it does
 * when things are NOT clean:
 *
 * - it resumes from the stored cursor rather than re-backfilling, which
 *   is also what lets the source enforce exactly-once against it;
 * - a refused ingest ENDS the connection instead of skipping, because a
 *   gap means the local copy no longer matches the source and appending
 *   onto a diverged stream would bury that;
 * - it never writes anything but its own replica stream, so a fault
 *   here cannot travel upstream.
 */

import {
  closeCampaignReplicaHarness,
  openCampaignReplicaHarness,
  replicaFundsPage,
  type ICampaignReplicaHarness,
  ControllableSocket,
} from '@/lib/campaign/replica/__tests__/replicaTestHarness';
import { HEARTBEAT_TIMEOUT_MS } from '@/types/multiplayer/Protocol';

import { CampaignReplicaSyncClient } from '../CampaignReplicaSyncClient';

const CAMPAIGN_ID = 'campaign-sync-client';
const GRANT_ID = 'grant-sync-client';
// Opaque epoch ids are 32 lowercase hex chars; the store enforces that
// shape, so a readable placeholder is not a valid epoch.
const EPOCH = 'a1b2c3d4e5f60718293a4b5c6d7e8f90';

/**
 * A delivery frame exactly as the grant channel puts it on the wire.
 * The schema is `.strict()`, so a frame missing `baseline` is not a
 * delivery at all - which is the point of validating rather than
 * casting.
 */
function deliveryFrame(startSequence: number, count: number): string {
  return JSON.stringify({
    kind: 'CampaignGrantDelivery',
    matchId: 'match-1',
    ts: '2026-08-23T00:00:00.000Z',
    campaignId: CAMPAIGN_ID,
    grantId: GRANT_ID,
    deliveryEpochId: EPOCH,
    baseline: { deliveryEpochId: EPOCH, effectiveGeneration: 1 },
    items: replicaFundsPage(CAMPAIGN_ID, startSequence, count),
  });
}

describe('CampaignReplicaSyncClient', () => {
  let harness: ICampaignReplicaHarness;

  beforeEach(async () => {
    harness = await openCampaignReplicaHarness();
  });

  afterEach(async () => {
    await closeCampaignReplicaHarness(harness);
  });

  function makeClient(
    socket: ControllableSocket,
    onClosed?: (r: string | null) => void,
  ) {
    return new CampaignReplicaSyncClient({
      url: 'ws://source.invalid/socket',
      matchId: 'match-1',
      campaignId: CAMPAIGN_ID,
      grantId: GRANT_ID,
      playerId: 'participant-guest',
      token: { grantId: GRANT_ID } as never,
      store: harness.store,
      socketFactory: () => socket,
      nowIso: () => '2026-08-23T00:00:00.000Z',
      onClosed,
    });
  }

  /** Lets queued ingest promises settle. */
  async function settle(): Promise<void> {
    for (let i = 0; i < 40; i += 1) await Promise.resolve();
    await new Promise<void>((r) => setTimeout(r, 0));
  }

  it('joins with a null cursor when it holds nothing yet', async () => {
    const socket = new ControllableSocket();
    const client = makeClient(socket);
    await client.connect();
    socket.emit('open');
    await settle();

    const join = JSON.parse(socket.sent[0] ?? '{}') as {
      kind: string;
      cursor: unknown;
    };
    expect(join.kind).toBe('CampaignGrantJoin');
    // Nothing stored, so nothing to resume from.
    expect(join.cursor).toBeNull();
    expect(client.status()).toBe('connecting');
  });

  it('ingests a delivery and then resumes from the stored cursor', async () => {
    const socket = new ControllableSocket();
    const client = makeClient(socket);
    await client.connect();
    socket.emit('open');
    await settle();
    socket.emit('message', deliveryFrame(1, 3));
    await settle();

    const state = await harness.store.readReplicaState(CAMPAIGN_ID, GRANT_ID);
    expect(state.lastDeliverySequence).toBe(3);

    // A fresh connection resumes rather than re-backfilling from zero -
    // re-asking for everything is how a duplicate gets double-applied.
    const reconnect = new ControllableSocket();
    const resumed = makeClient(reconnect);
    await resumed.connect();
    reconnect.emit('open');
    await settle();
    const join = JSON.parse(reconnect.sent[0] ?? '{}') as {
      cursor: { afterSequence: number } | null;
    };
    expect(join.cursor?.afterSequence).toBe(3);
  });

  it('ends the connection when an ingest is refused rather than skipping it', async () => {
    const socket = new ControllableSocket();
    const closes: (string | null)[] = [];
    const client = makeClient(socket, (reason) => closes.push(reason));
    await client.connect();
    socket.emit('open');
    await settle();

    // Sequences 3..4 with nothing stored is a GAP: the replica would be
    // missing 1..2 and would not know it.
    socket.emit('message', deliveryFrame(3, 2));
    await settle();

    expect(socket.closed).toBe(true);
    expect(client.status()).toBe('disconnected');
    expect(closes).toEqual(['delivery-gap']);
    // Nothing was written: a diverged stream must not be appended onto.
    const state = await harness.store.readReplicaState(CAMPAIGN_ID, GRANT_ID);
    expect(state.lastDeliverySequence).toBe(0);
  });

  it.each(['matchId', 'grantId'])(
    'ignores a delivery for another %s without acknowledging it',
    async (key) => {
      const socket = new ControllableSocket();
      const client = makeClient(socket);
      await client.connect();
      socket.emit('open');
      await settle();
      socket.emit(
        'message',
        JSON.stringify({
          ...JSON.parse(deliveryFrame(1, 1)),
          [key]: 'foreign',
        }),
      );
      await settle();
      expect(await harness.store.lastCursor(CAMPAIGN_ID, GRANT_ID)).toBeNull();
      expect(socket.sent).toHaveLength(1);
      expect(client.status()).toBe('connecting');
    },
  );

  it('echoes only its match heartbeat, after processing earlier deliveries', async () => {
    const socket = new ControllableSocket();
    const client = makeClient(socket);
    await client.connect();
    socket.emit('open');
    await settle();
    const heartbeat = {
      kind: 'Heartbeat',
      matchId: 'match-1',
      ts: '2026-08-23T01:02:03.000Z',
    };
    socket.emit('message', JSON.stringify({ ...heartbeat, matchId: 'other' }));
    socket.emit('message', deliveryFrame(1, 2));
    socket.emit('message', JSON.stringify(heartbeat));
    await settle();
    expect(socket.sent.slice(1).map((s) => JSON.parse(s))).toEqual([
      expect.objectContaining({ kind: 'CampaignGrantAck', ackedSequence: 2 }),
      heartbeat,
    ]);
  });

  it('releases a silent source even if it never sends a close frame, then resumes the applied cursor', async () => {
    jest.useFakeTimers();
    const socket = new ControllableSocket();
    const closed = jest.fn();
    const client = makeClient(socket, closed);
    try {
      await client.connect();
      socket.emit('open');
      await jest.advanceTimersByTimeAsync(0);
      socket.emit('message', deliveryFrame(1, 2));
      await jest.advanceTimersByTimeAsync(HEARTBEAT_TIMEOUT_MS - 1);
      expect(client.status()).toBe('connected');
      const heartbeat = {
        kind: 'Heartbeat',
        matchId: 'match-1',
        ts: '2026-08-23T01:02:03.000Z',
      };
      socket.emit('message', JSON.stringify(heartbeat));
      await jest.advanceTimersByTimeAsync(HEARTBEAT_TIMEOUT_MS - 1);
      expect(client.status()).toBe('connected');
      socket.emit(
        'message',
        JSON.stringify({ ...heartbeat, matchId: 'another' }),
      );
      await jest.advanceTimersByTimeAsync(1);
      expect(client.status()).toBe('disconnected');
      expect(closed).toHaveBeenCalledTimes(1);
      expect(closed).toHaveBeenCalledWith('source-silent');
      expect(socket.closed).toBe(true);
      const replacement = new ControllableSocket();
      const resumed = makeClient(replacement);
      await resumed.connect();
      replacement.emit('open');
      await jest.advanceTimersByTimeAsync(0);
      expect(JSON.parse(replacement.sent[0]).cursor).toMatchObject({
        deliveryEpochId: EPOCH,
        afterSequence: 2,
      });
      replacement.emit('message', deliveryFrame(3, 1));
      await jest.advanceTimersByTimeAsync(0);
      resumed.disconnect();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      client.disconnect();
      jest.useRealTimers();
    }
  });

  it('sends no join when it was disconnected while reading its cursor', async () => {
    const socket = new ControllableSocket();
    const client = makeClient(socket);
    await client.connect();
    socket.emit('open');
    client.disconnect();
    await settle();
    expect(socket.sent).toEqual([]);
  });

  it('ends the connection when its own cursor cannot be read', async () => {
    jest
      .spyOn(harness.store, 'lastCursor')
      .mockRejectedValueOnce(new Error('store down'));
    const socket = new ControllableSocket();
    const closes: (string | null)[] = [];
    const client = makeClient(socket, (reason) => closes.push(reason));
    await client.connect();
    socket.emit('open');
    await settle();
    expect(closes).toEqual(['replica-read-failed']);
    expect(socket.sent).toEqual([]);
    expect(client.status()).toBe('disconnected');
  });

  it('joins again after a join that could not be sent', async () => {
    jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate'] });
    try {
      const socket = new ControllableSocket();
      jest.spyOn(socket, 'send').mockImplementationOnce(() => {
        throw new Error('not writable');
      });
      const client = makeClient(socket);
      await client.connect();
      socket.emit('open');
      await jest.advanceTimersByTimeAsync(1999);
      expect(socket.sent).toEqual([]);
      await jest.advanceTimersByTimeAsync(1);
      expect(socket.sent).toHaveLength(1);
      client.disconnect();
      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });

  it('ignores frames that are not deliveries for this campaign', async () => {
    const socket = new ControllableSocket();
    const client = makeClient(socket);
    await client.connect();
    socket.emit('open');
    await settle();

    socket.emit('message', 'not json at all');
    socket.emit('message', JSON.stringify({ kind: 'Heartbeat' }));
    socket.emit(
      'message',
      JSON.stringify({
        ...JSON.parse(deliveryFrame(1, 1)),
        campaignId: 'someone-elses-campaign',
      }),
    );
    await settle();

    // None of those are ours; none of them ended the connection either.
    expect(socket.closed).toBe(false);
    const state = await harness.store.readReplicaState(CAMPAIGN_ID, GRANT_ID);
    expect(state.lastDeliverySequence).toBe(0);
  });
});
