/**
 * How a co-op campaign session stops: the host ends it, or nobody is
 * connected to it for a while and the server lets go of it.
 *
 * Ending is final for the session and never for the campaign: everybody
 * connected is told, a later connection is told the same, and the campaign
 * can be hosted again. Letting go is invisible: the next connection
 * rebuilds the session from the match store and the campaign journal.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { setImmediate as microtasksDone } from 'node:timers/promises';

import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry, IDLE_SESSION_MS } from '../CampaignHostRegistry';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import {
  MockWireSocket,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

const MATCH_ID = 'match-campaign';
const CAMPAIGN_ID = 'campaign-ending';
const ROOM_CODE = 'ABC234';

/** The codes of the terminal frames this socket was sent. */
function closeCodes(socket: MockWireSocket): unknown[] {
  return socket.sent.flatMap((frame) =>
    frame.kind === 'Close' ? [frame.code] : [],
  );
}

function sessionMeta(patch: Partial<IMatchMeta> = {}): IMatchMeta {
  const now = '2026-12-22T00:00:00.000Z';
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'pid_host',
    playerIds: ['pid_host'],
    sideAssignments: [{ playerId: 'pid_host', side: 'player' }],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 20, fogOfWar: false },
    layout: '1v1',
    roomCode: ROOM_CODE,
    coopCampaign: {
      campaignId: CAMPAIGN_ID,
      state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance: 1_000_000 },
      arbitrationMode: 'host-review',
    },
    ...patch,
  };
}

/** A battle launched from this session. */
function battleMeta(status: IMatchMeta['status']): IMatchMeta {
  return sessionMeta({
    matchId: 'match-battle',
    status,
    roomCode: undefined,
    coopCampaign: undefined,
    coopMission: {
      campaignId: CAMPAIGN_ID,
      sessionId: MATCH_ID,
      missionId: 'mission-1',
      acceptedHead: { branchId: 'root', revision: 1, effectiveGeneration: 1 },
      requestFingerprint: 'fingerprint',
    },
  });
}

async function openSession(...others: IMatchMeta[]) {
  const store = new InMemoryMatchStore({ quiet: true });
  for (const meta of [sessionMeta(), ...others]) await store.createMatch(meta);
  const registry = new CampaignHostRegistry({ matchStore: store });
  const entry = (await registry.getOrCreate(MATCH_ID))!;
  return { store, registry, entry };
}

async function connect(
  registry: CampaignHostRegistry,
  playerId = 'pid_host',
): Promise<MockWireSocket> {
  const socket = new MockWireSocket();
  await bindCampaignSyncConnection({
    socket,
    registry,
    matchId: MATCH_ID,
    verifiedPlayerId: playerId,
    logger: quietLogger,
    grantChannel: null,
  });
  return socket;
}

async function join(socket: MockWireSocket, playerId: string): Promise<void> {
  socket.emit(
    'message',
    JSON.stringify({
      kind: 'CampaignJoin',
      matchId: MATCH_ID,
      ts: nowIso(),
      playerId,
      role: playerId === 'pid_host' ? 'host' : 'guest',
      roomCode: ROOM_CODE,
    }),
  );
  for (let i = 0; i < 32; i += 1) await Promise.resolve();
}

describe('the host ends a co-op campaign session', () => {
  it('tells everybody connected, closes their sockets and lets go of the host', async () => {
    const { registry, entry, store } = await openSession();
    const host = await connect(registry);
    const guest = await connect(registry, 'pid_guest');
    await join(host, 'pid_host');
    await join(guest, 'pid_guest');

    expect(await registry.endSession(MATCH_ID)).toBe('ended');

    expect(closeCodes(host)).toEqual(['CAMPAIGN_SESSION_ENDED']);
    expect(closeCodes(guest)).toEqual(['CAMPAIGN_SESSION_ENDED']);
    expect([host.readyState, guest.readyState]).toEqual([3, 3]);
    expect(entry.host.isClosed()).toBe(true);
    expect(registry.size()).toBe(0);
    const meta = await store.getMatchMeta(MATCH_ID);
    expect(meta.status).toBe('completed');
    expect(meta.roomCode).toBeUndefined();
    expect(meta.coopSessionEndedAt).toEqual(expect.any(String));
  });

  it('answers a player who was away with the same news, and never reopens it', async () => {
    const { registry, store } = await openSession();
    await registry.endSession(MATCH_ID);

    const late = await connect(registry, 'pid_guest');
    expect(closeCodes(late)).toEqual(['CAMPAIGN_SESSION_ENDED']);
    // The same after a server restart: the match store remembers.
    const restarted = new CampaignHostRegistry({ matchStore: store });
    const later = await connect(restarted, 'pid_guest');
    expect(closeCodes(later)).toEqual(['CAMPAIGN_SESSION_ENDED']);
    expect(await restarted.getOrCreate(MATCH_ID)).toBeNull();
  });

  it('closes a session that was still being rebuilt when it was ended', async () => {
    const store = new InMemoryMatchStore({ quiet: true });
    await store.createMatch(sessionMeta());
    const registry = new CampaignHostRegistry({ matchStore: store });

    const rebuilding = registry.getOrCreate(MATCH_ID);
    await registry.endSession(MATCH_ID);
    await rebuilding;

    expect(registry.size()).toBe(0);
  });

  it('waits for the battle being fought, and changes nothing until it is over', async () => {
    const { registry, entry, store } = await openSession(battleMeta('active'));

    expect(await registry.endSession(MATCH_ID)).toBe('battle-in-progress');
    expect(entry.host.isClosed()).toBe(false);
    expect((await store.getMatchMeta(MATCH_ID)).status).toBe('lobby');

    await store.closeMatch('match-battle');
    expect(await registry.endSession(MATCH_ID)).toBe('ended');
  });

  it('waits for a battle launched while it records the finished ones', async () => {
    const { registry, store } = await openSession();
    const list = store.listMatches;
    jest.spyOn(store, 'listMatches').mockImplementation(async (filter) => {
      const found = await list(filter);
      // Read to find what is still to be recorded.
      if (filter?.status === 'completed')
        await store.createMatch(battleMeta('active'));
      return found;
    });

    expect(await registry.endSession(MATCH_ID)).toBe('battle-in-progress');
    expect((await store.getMatchMeta(MATCH_ID)).status).toBe('lobby');
  });

  it('waits for a launch already admitted to the host before checking for battles', async () => {
    const { registry, entry, store } = await openSession();
    const held = Promise.withResolvers<void>();
    const admitted = Promise.withResolvers<void>();
    const launching = entry.host.runBatchExclusive(async () => {
      admitted.resolve();
      await held.promise;
      await store.createMatch(battleMeta('active'));
    });
    await admitted.promise;
    const ending = registry.endSession(MATCH_ID);
    await microtasksDone();
    held.resolve();
    await launching;
    expect(await ending).toBe('battle-in-progress');
    expect(entry.host.isClosed()).toBe(false);
    expect(
      (await store.getMatchMeta(MATCH_ID)).coopSessionEndedAt,
    ).toBeUndefined();
  });

  it('still reopens a session whose match was closed for age, not ended', async () => {
    const { registry, store } = await openSession();
    registry.dispose(MATCH_ID);
    await store.closeMatch(MATCH_ID);

    expect(await registry.getOrCreate(MATCH_ID)).not.toBeNull();
  });
});

describe('a co-op campaign session whose log is damaged', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'campaign-session-damaged-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'session.db') }).initialize();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  const spend = (intentId: string) =>
    ({
      kind: 'SpendFunds',
      campaignId: CAMPAIGN_ID,
      intentId,
      payload: { amount: 1, reason: 'repairs' },
    }) as const;

  const FAULTS = {
    'cannot be read': (store: Required<ICampaignEventStore>) =>
      jest.spyOn(store, 'getEvents').mockRejectedValue(new Error('disk')),
    'cannot be proved': (store: Required<ICampaignEventStore>) =>
      jest
        .spyOn(store, 'getRecordedStateDigest')
        .mockResolvedValue('0'.repeat(64)),
  };
  const faults = Object.entries(FAULTS);

  /** Another process saved an order that this host fails to take over. */
  async function openDamaged(
    damage: (typeof faults)[number][1],
    ...others: IMatchMeta[]
  ) {
    const opened = await openSession(...others);
    const { host } = opened.entry;
    const elsewhere = new CampaignMatchHost({
      campaignId: CAMPAIGN_ID,
      hostPlayerId: 'pid_host',
      eventStore: new JournalCampaignEventStore(
        new SQLiteEventJournal(getSQLiteService().getDatabase(), nowIso),
      ),
      initialState: host.getState(),
    });
    await elsewhere.open();
    expect((await elsewhere.applyHostIntent(spend('elsewhere'))).ok).toBe(true);
    damage(
      (host as unknown as { eventStore: Required<ICampaignEventStore> })
        .eventStore,
    );
    await expect(host.applyHostIntent(spend('here'))).rejects.toThrow();
    return opened;
  }

  it.each(faults)('can be ended when it %s', async (_name, damage) => {
    const { registry, entry, store } = await openDamaged(damage);
    const guest = await connect(registry, 'pid_guest');

    expect(await registry.endSession(MATCH_ID)).toBe('ended');

    expect(closeCodes(guest)).toEqual(['CAMPAIGN_SESSION_ENDED']);
    expect(entry.host.isClosed()).toBe(true);
    expect(registry.size()).toBe(0);
    expect((await store.getMatchMeta(MATCH_ID)).coopSessionEndedAt).toEqual(
      expect.any(String),
    );
  });

  it.each(faults)(
    'waits for a battle still being fought when it %s',
    async (_name, damage) => {
      const { registry, entry, store } = await openDamaged(
        damage,
        battleMeta('active'),
      );

      expect(await registry.endSession(MATCH_ID)).toBe('battle-in-progress');

      expect(entry.host.isClosed()).toBe(false);
      expect(
        (await store.getMatchMeta(MATCH_ID)).coopSessionEndedAt,
      ).toBeUndefined();
    },
  );

  it.each(faults)(
    'ends for its creator only while unused when it %s',
    async (_name, damage) => {
      const { registry } = await openDamaged(damage);
      const campaign = { ...buildPopulatedCampaign(), id: CAMPAIGN_ID };
      expect(
        saveCampaign(buildSerializedCampaign(campaign, 'device', 1), 0).kind,
      ).toBe('ok');
      const socket = await connect(registry);
      expect(await registry.endUnusedSession(MATCH_ID)).toBe('in-use');

      socket.close();
      expect(await registry.endUnusedSession(MATCH_ID)).toBe('ended');
    },
  );
});

describe('a co-op campaign session nobody is connected to', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'campaign-session-idle-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'session.db') }).initialize();
    jest.useFakeTimers({
      doNotFake: ['nextTick', 'queueMicrotask', 'setImmediate'],
    });
  });

  afterEach(async () => {
    jest.useRealTimers();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  it('is let go after the idle time, and comes back with its progress', async () => {
    const { registry, entry } = await openSession();
    const spent = await entry.host.applyHostIntent({
      kind: 'SpendFunds',
      campaignId: CAMPAIGN_ID,
      intentId: 'spend-before-idle',
      payload: { amount: 250_000, reason: 'repairs' },
    });
    expect(spent.ok).toBe(true);

    await jest.advanceTimersByTimeAsync(IDLE_SESSION_MS);
    expect(registry.size()).toBe(0);
    expect(entry.host.isClosed()).toBe(true);

    const back = await registry.getOrCreate(MATCH_ID);
    expect(back?.host.getState().balance).toBe(750_000);
  });

  it('stays while anybody is connected, and the wait starts when the last one leaves', async () => {
    const { registry, entry } = await openSession();
    const leaveFirst = entry.connect();
    const leaveSecond = entry.connect();

    leaveFirst();
    leaveFirst();
    await jest.advanceTimersByTimeAsync(IDLE_SESSION_MS * 2);
    expect(registry.size()).toBe(1);

    leaveSecond();
    await jest.advanceTimersByTimeAsync(IDLE_SESSION_MS - 1);
    expect(registry.size()).toBe(1);
    await jest.advanceTimersByTimeAsync(1);
    expect(registry.size()).toBe(0);
  });

  it('counts a campaign socket as a connection until it closes', async () => {
    const { registry } = await openSession();
    await jest.advanceTimersByTimeAsync(IDLE_SESSION_MS - 1);
    const socket = await connect(registry);
    await jest.advanceTimersByTimeAsync(1);
    expect(registry.size()).toBe(1);

    socket.close();
    await jest.advanceTimersByTimeAsync(IDLE_SESSION_MS);
    expect(registry.size()).toBe(0);
  });

  it('stays while a battle launched from it is still being fought', async () => {
    const { registry, store } = await openSession(battleMeta('active'));

    await jest.advanceTimersByTimeAsync(IDLE_SESSION_MS);
    expect(registry.size()).toBe(1);

    await store.closeMatch('match-battle');
    await jest.advanceTimersByTimeAsync(IDLE_SESSION_MS);
    expect(registry.size()).toBe(0);
  });

  it('stays when its log lives only in memory, which nothing could rebuild', async () => {
    resetSQLiteService();
    const { registry, entry } = await openSession();
    expect(entry.eventStoreDurability).toBe('ephemeral');

    await jest.advanceTimersByTimeAsync(IDLE_SESSION_MS * 3);
    expect(registry.size()).toBe(1);
  });
});
