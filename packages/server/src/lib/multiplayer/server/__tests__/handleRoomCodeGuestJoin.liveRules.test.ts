/**
 * Room-code guest replica keeps committed rules current after it joined.
 *
 * Once a GM-only fact precedes it, every SetHouseRules save is withheld
 * from a campaign-scope guest, so the grant page that reads it is quiet: no
 * item, no CampaignGrantDelivery. The page's public committed rules still
 * reach the durable replica as a replica-owned rules fact, never as a
 * delivered item, so item rows, delivery sequences and wire frames stay as
 * they were. A server restart and a rejoin with the stored cursor read the
 * current rules, and a rejoin refreshes a replica written before this fact
 * existed.
 */

import { isDeepStrictEqual } from 'node:util';

import type { ICampaignGrantDeliveryItem } from '@/lib/campaign/delivery/campaignDeliveryTypes';
import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { CampaignHouseRules } from '@/types/gameplay/HouseRules';

import { foldRoomCodeGuestReplica } from '@/lib/campaign/coop/roomCodeGuestHydration';
import {
  EVENT_TS,
  ISSUER_PUBLIC_KEY,
  REVOKED_AT,
  closeCampaignDeliveryHarness,
  openCampaignDeliveryHarness,
} from '@/lib/campaign/delivery/__tests__/grantProjectionHarness';
import { SQLiteCampaignReplicaStore } from '@/lib/campaign/replica/SQLiteCampaignReplicaStore';
import { appendCampaignEvent } from '@/lib/campaign/sync/__tests__/appendCampaignEvent.test-helpers';
import { freezeCampaignEvent } from '@/lib/campaign/sync/campaignEventScope';
import { bindCampaignSyncConnection } from '@/lib/multiplayer/server/bindCampaignSyncConnection';
import { CampaignHostRegistry } from '@/lib/multiplayer/server/CampaignHostRegistry';
import { selectCampaignEventStore } from '@/lib/multiplayer/server/getCampaignEventStore';
import { _resetRoomCodeGuestIssuerForTest } from '@/lib/multiplayer/server/handleRoomCodeGuestJoin';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import {
  ManualLiveSource,
  MockWireSocket,
  drain,
  framesOf,
  harnessGrantChannel,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

const MATCH_ID = 'match-room-code-live-rules';
const CAMPAIGN_ID = 'campaign-room-code-live-rules';
const HOST_ID = 'pid_host';
const GUEST_ID = 'pid_guest';
const ROOM_CODE = 'ABC234';
const GM_MARKER = 'WITHHELD-GM-LIVE-RULES';
const SAVE_SECRET_PILOT = 'pilot-withheld-live-save';
const ISSUER = {
  publicKey: ISSUER_PUBLIC_KEY,
  privateKey: 'unused-room-code-issuer',
};

/** A committed selection; `revision` tells the saves apart. */
function rules(revision: number): CampaignHouseRules {
  return {
    baseId: 'mekstation',
    baseVersion: 1,
    revision,
    overrides: { hullDownCover: 'stack' },
  };
}

let harness: Awaited<ReturnType<typeof openCampaignDeliveryHarness>>;
let registry: CampaignHostRegistry;
let replica: SQLiteCampaignReplicaStore;
let live: ManualLiveSource;

type Host = NonNullable<ReturnType<CampaignHostRegistry['get']>>['host'];

describe('room-code guest replica rules after join', () => {
  beforeEach(async () => {
    harness = await openCampaignDeliveryHarness();
    replica = freshReplicaStore();
    live = new ManualLiveSource();
    registry = new CampaignHostRegistry();
    await registry.register(MATCH_ID, {
      campaignId: CAMPAIGN_ID,
      hostPlayerId: HOST_ID,
      roomCode: ROOM_CODE,
      arbitrationMode: 'auto-approve',
      state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance: 1_000_000 },
    });
    quietLogger.error.mockClear();
    quietLogger.warn.mockClear();
  });

  afterEach(async () => {
    registry.dispose(MATCH_ID);
    _resetRoomCodeGuestIssuerForTest();
    await closeCampaignDeliveryHarness(harness);
  });

  it('records a withheld rules save on a quiet page without a delivered item', async () => {
    await appendGmFunds(host(), GM_MARKER, 42);
    const socket = await joinGuest();
    const before = await replicaRead();
    expect('houseRules' in before.state).toBe(false);
    const itemsBefore = replicaItemRows();
    const sentBefore = socket.sent.length;

    await appendRulesSave(host(), rules(5));
    live.wake();
    await drainUntilRules(rules(5));

    const after = await replicaRead();
    expect(after.state).toEqual({ ...before.state, houseRules: rules(5) });
    expect(after.lastCursor).toEqual(before.lastCursor);
    expect(replicaItemRows()).toEqual(itemsBefore);
    expect(socket.sent.slice(sentBefore)).toEqual([]);
    expect(JSON.stringify(after)).not.toContain(SAVE_SECRET_PILOT);
    expect(JSON.stringify(after)).not.toContain(GM_MARKER);
    expect(JSON.stringify(socket.sent)).not.toContain(SAVE_SECRET_PILOT);
  });

  it('follows a later change and a clear after the first join', async () => {
    await appendGmFunds(host(), GM_MARKER, 42);
    await appendRulesSave(host(), rules(4));
    await joinGuest();
    expect((await replicaRead()).state.houseRules).toEqual(rules(4));
    const itemsBefore = replicaItemRows();

    await appendRulesSave(host(), rules(6));
    live.wake();
    await drainUntilRules(rules(6));

    await appendRulesSave(host(), undefined);
    live.wake();
    await drainUntilRules(undefined);
    const cleared = await replicaRead();
    expect('houseRules' in cleared.state).toBe(false);
    expect(replicaItemRows()).toEqual(itemsBefore);
  });

  it('keeps the rules across a restart and refreshes them on a cursor rejoin', async () => {
    await appendGmFunds(host(), GM_MARKER, 42);
    const first = await joinGuest();
    await appendRulesSave(host(), rules(7));
    live.wake();
    await drainUntilRules(rules(7));
    const cursor = (await replicaRead()).lastCursor;
    first.close();

    // Restart: a new store instance over the same database reads the fact.
    replica = freshReplicaStore();
    expect((await replicaRead()).state.houseRules).toEqual(rules(7));

    // Committed while nobody was connected: the rejoin's projection from
    // the stored cursor carries it.
    await appendRulesSave(host(), rules(8));
    const itemsBefore = replicaItemRows();
    const second = await joinGuest();
    expect(snapshotState(second).houseRules).toEqual(rules(8));
    const rejoined = await replicaRead();
    expect(rejoined.state.houseRules).toEqual(rules(8));
    expect(rejoined.lastCursor).toEqual(cursor);
    expect(replicaItemRows()).toEqual(itemsBefore);
    expect(JSON.stringify(second.sent)).not.toContain(SAVE_SECRET_PILOT);
    expect(JSON.stringify(second.sent)).not.toContain(GM_MARKER);
  });

  it('refreshes a replica written before the rules fact on rejoin', async () => {
    await appendGmFunds(host(), GM_MARKER, 42);
    await appendRulesSave(host(), rules(2));
    // The replica an earlier build wrote: its hydration row names no head
    // and it holds no rules fact.
    const legacy = await joinGuest(legacyReplicaStore());
    legacy.close();
    replica = freshReplicaStore();
    const stored = await replicaRead();
    expect(stored.state.houseRules).not.toEqual(rules(3));

    await appendRulesSave(host(), rules(3));
    const itemsBefore = replicaItemRows();
    const rejoined = await joinGuest();
    expect(snapshotState(rejoined).houseRules).toEqual(rules(3));
    expect((await replicaRead()).state.houseRules).toEqual(rules(3));
    expect(replicaItemRows()).toEqual(itemsBefore);
  });

  it('sends the rejoin snapshot only after the join wrote its rules', async () => {
    await appendGmFunds(host(), GM_MARKER, 42);
    const first = await joinGuest();
    first.close();
    await appendRulesSave(host(), rules(11));
    // A slow disk: the rules write finishes well after the projection.
    replica = slowRulesReplicaStore();
    const rejoined = await joinGuest();
    expect(snapshotState(rejoined).houseRules).toEqual(rules(11));
  });

  it('records nothing once the grant is revoked', async () => {
    await appendGmFunds(host(), GM_MARKER, 42);
    await appendRulesSave(host(), rules(4));
    const socket = await joinGuest();
    expect((await replicaRead()).state.houseRules).toEqual(rules(4));
    harness.grantStore.revokeGrant(activeGuestGrantId(), REVOKED_AT);

    await appendRulesSave(host(), rules(9));
    live.wake();
    await drain();
    await drain();
    expect(JSON.stringify(socket.sent)).not.toContain(SAVE_SECRET_PILOT);
    const read = await replica.readReplicaState(
      CAMPAIGN_ID,
      revokedGuestGrantId(),
      foldRoomCodeGuestReplica,
    );
    expect(read.state.houseRules).toEqual(rules(4));
  });
});

/** The registered host. */
function host(): Host {
  const entry = registry.get(MATCH_ID);
  if (entry === null) throw new Error('expected a registered host');
  return entry.host;
}

/** A replica store over the shared database with a fixed clock. */
function freshReplicaStore(): SQLiteCampaignReplicaStore {
  return new SQLiteCampaignReplicaStore(
    getSQLiteService().getDatabase(),
    function () {
      return EVENT_TS;
    },
  );
}

/**
 * The store an earlier build used: the hydration row carries no projector
 * head, and nothing but delivered items is written.
 */
/** A store whose rules writes land only after a timer turn. */
function slowRulesReplicaStore(): SQLiteCampaignReplicaStore {
  const store = freshReplicaStore();
  const record = store.recordCommittedRules.bind(store);
  store.recordCommittedRules = async function (campaignId, grantId, fact) {
    await new Promise<void>((resolve) => {
      setTimeout(resolve, 25);
    });
    return record(campaignId, grantId, fact);
  };
  return store;
}

function legacyReplicaStore(): SQLiteCampaignReplicaStore {
  const store = freshReplicaStore();
  const ingest = store.ingest.bind(store);
  store.ingest = function (campaignId, grantId, delivery) {
    return ingest(campaignId, grantId, {
      deliveryEpochId: delivery.deliveryEpochId,
      items: delivery.items.map(withoutHydrationHead),
    });
  };
  const recordable = store as unknown as Record<string, unknown>;
  if (typeof recordable['recordCommittedRules'] === 'function') {
    recordable['recordCommittedRules'] = async function () {
      return { kind: 'unchanged' };
    };
  }
  return store;
}

/** The hydration row as an earlier build stored it. */
function withoutHydrationHead(
  item: ICampaignGrantDeliveryItem,
): ICampaignGrantDeliveryItem {
  if (
    item.deliverySequence !== 1 ||
    item.event.type !== 'CampaignSnapshotPublished'
  ) {
    return item;
  }
  return {
    deliverySequence: item.deliverySequence,
    event: { ...item.event, payload: { state: item.event.payload.state } },
  };
}

/** Binds and joins the guest, waiting for its baseline snapshot. */
async function joinGuest(
  store: SQLiteCampaignReplicaStore = replica,
): Promise<MockWireSocket> {
  const socket = new MockWireSocket();
  await bindCampaignSyncConnection({
    socket,
    registry,
    matchId: MATCH_ID,
    verifiedPlayerId: GUEST_ID,
    logger: quietLogger,
    grantChannel: harnessGrantChannel(harness, 'snapshot-plus-tail'),
    replicaStore: store,
    roomCodeGrantIssuer: ISSUER,
    grantLiveSource: live,
  });
  socket.inbound({
    kind: 'CampaignJoin' as const,
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId: GUEST_ID,
    role: 'guest' as const,
    roomCode: ROOM_CODE,
  });
  await drain(function () {
    return framesOf(socket, 'CampaignSnapshot').length > 0;
  });
  await drain();
  return socket;
}

/** The room-code reader over the active guest grant's replica. */
function replicaRead() {
  return replica.readReplicaState(
    CAMPAIGN_ID,
    activeGuestGrantId(),
    foldRoomCodeGuestReplica,
  );
}

/** Waits until the replica reads `expected` as its committed rules. */
async function drainUntilRules(
  expected: CampaignHouseRules | undefined,
): Promise<void> {
  let current: unknown = 'unread';
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    await drain();
    current = (await replicaRead()).state.houseRules;
    if (isDeepStrictEqual(current, expected)) return;
  }
  expect(current).toEqual(expected);
}

/** Stored item rows (payload bytes and revisions) of the guest stream. */
function replicaItemRows(): readonly unknown[] {
  return getSQLiteService()
    .getDatabase()
    .prepare(
      `SELECT stream_revision, payload_json, event_digest
       FROM event_journal_events
       WHERE stream_type = 'campaign-replica' AND stream_id = ?
       ORDER BY stream_revision`,
    )
    .all(`${CAMPAIGN_ID}#${activeGuestGrantId()}`);
}

/** The first CampaignSnapshot frame's state. */
function snapshotState(socket: MockWireSocket): ICampaignAuthoritativeState {
  const frame = framesOf(socket, 'CampaignSnapshot')[0];
  if (frame === undefined) throw new Error('expected a CampaignSnapshot');
  return (
    frame.event.payload as { readonly state: ICampaignAuthoritativeState }
  ).state;
}

/** Active grant minted for the guest. */
function activeGuestGrantId(): string {
  const grant = harness.grantStore.listGrants(CAMPAIGN_ID).find(function (row) {
    return row.participantId === GUEST_ID && row.revokedAt === null;
  });
  if (grant === undefined) throw new Error('expected an active guest grant');
  return grant.grantId;
}

/** The guest grant after revocation. */
function revokedGuestGrantId(): string {
  const grant = harness.grantStore.listGrants(CAMPAIGN_ID).find(function (row) {
    return row.participantId === GUEST_ID;
  });
  if (grant === undefined) throw new Error('expected a guest grant');
  return grant.grantId;
}

/**
 * Appends a campaign-scope SetHouseRules save whose whole state carries a
 * GM-only pilot; `undefined` clears the selection.
 */
async function appendRulesSave(
  target: Host,
  houseRules: CampaignHouseRules | undefined,
): Promise<void> {
  const sequence = await target.getEventLog().nextSequence();
  await appendCampaignEvent(
    selectCampaignEventStore().store,
    CAMPAIGN_ID,
    freezeCampaignEvent({
      type: 'CampaignSnapshotPublished',
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: EVENT_TS,
      authorPlayerId: HOST_ID,
      scope: 'campaign',
      payload: {
        state: {
          ...createEmptyCampaignState(CAMPAIGN_ID),
          balance: 42,
          pilots: {
            [SAVE_SECRET_PILOT]: { pilotId: SAVE_SECRET_PILOT, name: 'Ghost' },
          },
          ...(houseRules === undefined ? {} : { houseRules }),
        },
        revision: sequence,
      },
    }),
  );
}

/** Appends a gm-scope funds marker that must never reach the guest. */
async function appendGmFunds(
  target: Host,
  reason: string,
  balance: number,
): Promise<void> {
  const sequence = await target.getEventLog().nextSequence();
  await appendCampaignEvent(
    selectCampaignEventStore().store,
    CAMPAIGN_ID,
    freezeCampaignEvent({
      type: 'FundsChanged',
      sequence,
      campaignId: CAMPAIGN_ID,
      ts: EVENT_TS,
      authorPlayerId: HOST_ID,
      scope: 'gm',
      payload: { delta: 0, reason, balance },
    }),
  );
}
