/**
 * @jest-environment node
 *
 * A player joins by room code while a device paired with a grant of the same
 * player is connected: real WebSockets, the production channel wiring and
 * seats, the real guest transport and the real replica client.
 */
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket, WebSocketServer } from 'ws';

import type {
  CampaignEventScope,
  ICampaignAuthoritativeState,
} from '@/types/campaign/CampaignSync';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  campaignEventFromMessage,
  connectCampaignSyncTransport,
} from '@/lib/campaign/coop/campaignSyncTransport';
import { readParticipantDeliveryCursor } from '@/lib/campaign/delivery/participantDeliveryCursor';
import { CampaignReplicaSyncClient } from '@/lib/campaign/replica/CampaignReplicaSyncClient';
import { campaignReplicaStreamId } from '@/lib/campaign/replica/campaignReplicaTypes';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { createCampaignReplicaStoreFromSqlite } from '../campaignGrantChannelDeps';
import { createCampaignSessionMembershipPort } from '../campaignSessionMembershipPort';
import {
  drain,
  issueSignedGrant,
  quietLogger,
} from './campaignGrantChannel.test-helpers';
import {
  CAMPAIGN_ID,
  GUEST_ID,
  HOST_ID,
  MATCH_ID,
  ROOM_CODE,
  advanceDay,
  appendGmFunds,
  closeRoomCodeGuestSession,
  entry,
  harness,
  openRoomCodeGuestSession,
  registry,
} from './handleRoomCodeGuestJoin.test-helpers';

const WIDE: readonly CampaignEventScope[] = ['gm', 'campaign'];
const NARROW: readonly CampaignEventScope[] = ['campaign'];
const now = () => new Date().toISOString();

type Signed = Awaited<ReturnType<typeof issueSignedGrant>>;

describe('a room-code join beside a paired device', () => {
  let server: WebSocketServer;
  let withSeats: boolean;
  let issues: number;
  let ended: (string | null)[];
  const open: { close(): void }[] = [];

  beforeEach(async () => {
    await openRoomCodeGuestSession();
    withSeats = true;
    issues = 0;
    ended = [];
    server = new WebSocketServer({ host: '127.0.0.1', port: 0 });
    server.on('connection', (socket, request) => {
      const { searchParams } = new URL(request.url ?? '', 'ws://local');
      void bindCampaignSyncConnection({
        socket: socket as never,
        matchId: MATCH_ID,
        verifiedPlayerId: searchParams.get('playerId') ?? '',
        registry,
        logger: quietLogger,
        // As the server starts it: no grant channel given, durable seats.
        membership: withSeats ? createCampaignSessionMembershipPort() : null,
      });
    });
    await once(server, 'listening');
  });

  afterEach(async () => {
    for (const each of open.splice(0)) each.close();
    for (const socket of server.clients) socket.terminate();
    await new Promise((resolve) => server.close(resolve));
    await closeRoomCodeGuestSession();
  });

  const url = (query = '') => {
    const address = server.address();
    assert.ok(address !== null && typeof address === 'object');
    return `ws://127.0.0.1:${address.port}/${query}`;
  };

  const issue = (
    scopes: readonly CampaignEventScope[],
    participantId = GUEST_ID,
  ): Promise<Signed> =>
    issueSignedGrant(harness, {
      campaignId: CAMPAIGN_ID,
      participantId,
      scopes,
      // One minute apart, so the grants have a fixed order.
      issuedAt: new Date(
        Date.now() - 3_600_000 + 60_000 * issues++,
      ).toISOString(),
      expiresAt: new Date(Date.now() + 86_400_000).toISOString(),
    });

  const cursor = ({ grant }: Signed) =>
    readParticipantDeliveryCursor(harness.db, {
      campaignId: CAMPAIGN_ID,
      grantId: grant.grantId,
      participantId: grant.participantId,
    });

  /** Every stored row of a device, whole. */
  const rows = ({ grant }: Signed) =>
    harness.db
      .prepare(
        'SELECT * FROM event_journal_events WHERE stream_id = ? ORDER BY stream_revision',
      )
      .all(campaignReplicaStreamId(CAMPAIGN_ID, grant.grantId));

  /** All stored numbering: every epoch and every number handed out. */
  const numbering = () => ({
    epochs: harness.db.prepare('SELECT * FROM delivery_epoch').all(),
    numbers: harness.db
      .prepare(
        'SELECT * FROM delivery_event_mapping ORDER BY delivery_epoch_id, delivery_sequence',
      )
      .all(),
  });

  const grants = () => harness.grantStore.listGrants(CAMPAIGN_ID);

  /** Pairs a device over TCP and leaves it connected. */
  async function pair({ grant, token }: Signed) {
    const closed: (string | null)[] = [];
    const client = new CampaignReplicaSyncClient({
      url: url(`?playerId=${grant.participantId}`),
      matchId: MATCH_ID,
      campaignId: CAMPAIGN_ID,
      grantId: grant.grantId,
      playerId: grant.participantId,
      token,
      store: createCampaignReplicaStoreFromSqlite(now),
      socketFactory: (address) => new WebSocket(address) as never,
      nowIso: now,
      onClosed: (reason) => {
        closed.push(reason);
        ended.push(reason);
      },
    });
    open.push({ close: () => client.disconnect() });
    await client.connect();
    return { client, closed };
  }

  /** Waits until a device has stored and reported exactly this many items. */
  async function reaches(device: Signed, count: number): Promise<void> {
    await drain(
      () => ended.length > 0 || cursor(device)?.ackedSequence === count,
    );
    expect(ended).toEqual([]);
    expect(cursor(device)?.ackedSequence).toBe(count);
  }

  /** Joins through the page's own transport and waits for the first state. */
  async function join(role: 'guest' | 'host', confirms = true) {
    const heard: string[] = [];
    const states: ICampaignAuthoritativeState[] = [];
    const errors: unknown[] = [];
    const wire: IServerMessage[] = [];
    const transport = connectCampaignSyncTransport({
      matchId: MATCH_ID,
      playerId: role === 'host' ? HOST_ID : GUEST_ID,
      wireToken: `${role}-wire`,
      role,
      ...(role === 'guest' && {
        roomCode: ROOM_CODE,
        expectedCampaignId: CAMPAIGN_ID,
      }),
      ...(role === 'guest' && confirms && { guestViews: true as const }),
      url: url(),
      socketFactory: (address) => new WebSocket(address) as never,
    });
    open.push(transport);
    transport.onError((error) => errors.push(error));
    if (role === 'guest' && confirms)
      transport.installGuestViewApplier?.(() => true);
    transport.onFrame((message) => {
      wire.push(message);
      const event = campaignEventFromMessage(message);
      if (!event) return;
      heard.push(event.type);
      if (event.type === 'CampaignSnapshotPublished')
        states.push(event.payload.state);
    });
    await drain(() => states.length > 0);
    expect(states.length).toBeGreaterThan(0);
    return { transport, heard, states, errors, wire };
  }

  it.each([
    ['confirms each view', true],
    ['is an older page', false],
  ])('keeps the device going when the guest %s', async (_name, confirms) => {
    const share = await issue(NARROW);
    await advanceDay('one');
    const device = await pair(share);
    await reaches(share, 2);
    const before = { rows: rows(share), cursor: cursor(share) };
    const stored = numbering();
    const issued = grants();

    const guest = await join('guest', confirms);
    expect(guest.states[0]).toEqual(entry().host.getState());
    expect(guest.states[0]).toMatchObject({ day: 1, balance: 1_000_000 });
    // The join reused the grant.
    expect(grants()).toEqual(issued);

    await advanceDay('two');
    await reaches(share, 3);
    await drain(() => guest.heard.includes('CampaignDayAdvanced'));
    expect(guest.heard).toContain('CampaignDayAdvanced');
    expect(guest.errors).toEqual([]);
    expect(device.closed).toEqual([]);
    expect(device.client.status()).toBe('connected');
    expect(rows(share).slice(0, 2)).toEqual(before.rows);
    expect(cursor(share)?.deliveryEpochId).toBe(before.cursor?.deliveryEpochId);
    expect(numbering().epochs).toEqual(stored.epochs);
    expect(numbering().numbers).toHaveLength(stored.numbers.length + 1);
  });

  it('keeps the device going through repeated joins and its own reconnect', async () => {
    // Without durable seats every join takes the room-code path again.
    withSeats = false;
    const share = await issue(NARROW);
    const first = await pair(share);
    await reaches(share, 1);
    const epoch = cursor(share)?.deliveryEpochId;
    (await join('guest')).transport.close();
    await advanceDay('one');
    await reaches(share, 2);
    first.client.disconnect();
    (await join('guest')).transport.close();
    await advanceDay('two');
    const again = await join('guest');
    expect(again.states[0]).toMatchObject({ day: 2, balance: 1_000_000 });
    const second = await pair(share);
    await reaches(share, 3);
    await advanceDay('three');
    await reaches(share, 4);
    expect([first.closed, second.closed]).toEqual([[], []]);
    expect(cursor(share)?.deliveryEpochId).toBe(epoch);
    expect(grants()).toHaveLength(1);
  });

  it('keeps a device whose equal grant came after the room-code grant', async () => {
    withSeats = false;
    (await join('guest')).transport.close();
    expect(grants()).toHaveLength(1);
    expect(numbering()).toEqual({ epochs: [], numbers: [] });
    const share = await issue(NARROW);
    const device = await pair(share);
    await reaches(share, 1);
    const stored = numbering();
    await join('guest');
    expect(grants()).toHaveLength(2);
    await advanceDay('one');
    await reaches(share, 2);
    expect(device.closed).toEqual([]);
    expect(numbering().epochs).toEqual(stored.epochs);
  });

  it('keeps both devices of a player whose grants show different events', async () => {
    const wide = await issue(WIDE);
    const narrow = await issue(NARROW);
    await appendGmFunds(entry().host, 'SECRET', 5);
    const one = await pair(wide);
    const two = await pair(narrow);
    await reaches(wide, 2);
    await reaches(narrow, 1);
    const stored = numbering();
    await join('guest');
    await advanceDay('one');
    await reaches(wide, 3);
    await reaches(narrow, 2);
    expect([one.closed, two.closed]).toEqual([[], []]);
    expect(numbering().epochs).toEqual(stored.epochs);
    expect(numbering().numbers).toHaveLength(stored.numbers.length + 2);
  });

  it('never shows the guest what its grant withholds', async () => {
    const share = await issue(NARROW);
    await advanceDay('one');
    await appendGmFunds(entry().host, 'SECRET-REASON', 5);
    await pair(share);
    await reaches(share, 2);
    const guest = await join('guest');
    await advanceDay('two');
    await reaches(share, 3);
    await drain(() => guest.heard.includes('CampaignDayAdvanced'));
    expect(guest.heard).toContain('CampaignDayAdvanced');
    expect(guest.states[0]).toMatchObject({ day: 1, balance: 1_000_000 });
    expect(JSON.stringify(guest.wire)).not.toMatch(/SECRET|deliver/i);
  });

  it('joins the game master without touching the numbering', async () => {
    const own = await issue(WIDE, HOST_ID);
    await advanceDay('one');
    const device = await pair(own);
    await reaches(own, 2);
    const stored = numbering();
    const gm = await join('host');
    expect(gm.states[0]).toMatchObject({ day: 1, balance: 1_000_000 });
    expect(numbering()).toEqual(stored);
    expect(grants()).toHaveLength(1);
    await advanceDay('two');
    await reaches(own, 3);
    expect(device.closed).toEqual([]);
    expect(numbering().epochs).toEqual(stored.epochs);
  });
});
