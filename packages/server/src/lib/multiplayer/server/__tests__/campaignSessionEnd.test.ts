/**
 * How a co-op campaign session stops: the host ends it, or nobody is
 * connected to it for a while and the server lets go of it.
 *
 * Ending is final for the session and never for the campaign: everybody
 * connected is told, a later connection is told the same, and the campaign
 * can be hosted again. Letting go is invisible: the next connection
 * rebuilds the session from the match store and the campaign journal.
 */
import { EventEmitter } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IServerMessage } from '@/types/multiplayer/Protocol';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import type { IMatchSocket } from '../ServerMatchSocketTypes';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry, IDLE_SESSION_MS } from '../CampaignHostRegistry';
import { InMemoryMatchStore } from '../InMemoryMatchStore';

const MATCH_ID = 'match-campaign';
const CAMPAIGN_ID = 'campaign-ending';
const ROOM_CODE = 'ABC234';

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

  /** The codes of the terminal frames this socket was sent. */
  closeCodes(): unknown[] {
    return this.sent.flatMap((frame) =>
      frame.kind === 'Close' ? [frame.code] : [],
    );
  }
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

const quietLogger = { error: jest.fn(), log: jest.fn(), warn: jest.fn() };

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
    replicaStore: null,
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

    expect(host.closeCodes()).toEqual(['CAMPAIGN_SESSION_ENDED']);
    expect(guest.closeCodes()).toEqual(['CAMPAIGN_SESSION_ENDED']);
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
    expect(late.closeCodes()).toEqual(['CAMPAIGN_SESSION_ENDED']);
    // The same after a server restart: the match store remembers.
    const restarted = new CampaignHostRegistry({ matchStore: store });
    const later = await connect(restarted, 'pid_guest');
    expect(later.closeCodes()).toEqual(['CAMPAIGN_SESSION_ENDED']);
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

  it('still reopens a session whose match was closed for age, not ended', async () => {
    const { registry, store } = await openSession();
    registry.dispose(MATCH_ID);
    await store.closeMatch(MATCH_ID);

    expect(await registry.getOrCreate(MATCH_ID)).not.toBeNull();
  });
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
