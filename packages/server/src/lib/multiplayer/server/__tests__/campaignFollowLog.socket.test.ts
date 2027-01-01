/**
 * Players connected to a host that does nothing hear what another server
 * process saved to the campaign, without any order here. Real sockets binder,
 * registry, seats and SQLite journal; the other process is a second host on
 * its own connection to the same file.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { UnsequencedCampaignEvent } from '@/lib/multiplayer/server/CampaignMatchHostIntent';
import type { CampaignEventScope } from '@/types/campaign/CampaignSync';

import { replayCampaignEvents } from '@/lib/campaign/sync/applyCampaignEvent';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { CampaignMatchHost } from '@/lib/multiplayer/server/CampaignMatchHost';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry, FOLLOW_LOG_MS } from '../CampaignHostRegistry';
import { createCampaignSessionMembershipPort } from '../campaignSessionMembershipPort';
import { getDefaultMatchStore } from '../getDefaultMatchStore';
import {
  MockWireSocket,
  framesOf,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

const ID = 'campaign-followed';
const MATCH = 'match-followed';
const START = 1_000_000;

let dir: string;
let registry: CampaignHostRegistry;
let connections: Database.Database[];

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'follow-log-'));
  connections = [];
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'j.db') }).initialize();
  registry = new CampaignHostRegistry();
});
afterEach(async () => {
  registry.dispose(MATCH);
  jest.useRealTimers();
  jest.restoreAllMocks();
  for (const db of connections) db.close();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true });
});

const flush = async (): Promise<void> => {
  for (let i = 0; i < 600; i += 1) await Promise.resolve();
};
/** `looks` times the wait between two looks into the log. */
const wait = (looks = 1) =>
  jest.advanceTimersByTimeAsync(looks * FOLLOW_LOG_MS);

const state = () => ({ ...createEmptyCampaignState(ID), balance: START });

/** What another process does to the campaign. */
async function otherProcess() {
  const db = new Database(path.join(dir, 'j.db'));
  connections.push(db);
  const store = new JournalCampaignEventStore(
    new SQLiteEventJournal(db, nowIso),
  );
  const host = new CampaignMatchHost({
    campaignId: ID,
    hostPlayerId: 'pid_gm',
    eventStore: store,
    initialState: state(),
  });
  await host.open();
  const event = (
    rest: Pick<UnsequencedCampaignEvent, 'type' | 'payload'>,
    scope: CampaignEventScope = 'campaign',
    ts = nowIso(),
  ) =>
    host._commitEventsForTests([
      {
        campaignId: ID,
        authorPlayerId: 'pid_gm',
        ts,
        scope,
        ...rest,
      } as UnsequencedCampaignEvent,
    ]);
  return {
    host,
    log: () => store.getEvents(ID, 0),
    funds: (balance: number, scope?: CampaignEventScope) =>
      event(
        {
          type: 'FundsChanged',
          payload: { delta: -1, reason: `to ${balance}`, balance },
        },
        scope,
      ),
    remove: (participantId: string, ts?: string) =>
      event(
        { type: 'ParticipantRemoved', payload: { participantId } },
        'campaign',
        ts,
      ),
  };
}

/** A game master and two players at the table, and nobody orders anything. */
async function table() {
  const membership = createCampaignSessionMembershipPort();
  const entry = await registry.register(MATCH, {
    campaignId: ID,
    hostPlayerId: 'pid_gm',
    roomCode: 'ABC234',
    state: state(),
  });
  expect(entry.eventStoreDurability).toBe('journal');
  const other = await otherProcess();
  const { eventStore } = entry.host as unknown as {
    eventStore: JournalCampaignEventStore;
  };
  const head = jest.spyOn(eventStore, 'highestSequence');
  const read = jest.spyOn(eventStore, 'getEvents');
  const seat = async (playerId: string): Promise<MockWireSocket> => {
    const socket = new MockWireSocket();
    await bindCampaignSyncConnection({
      socket,
      registry,
      matchId: MATCH,
      verifiedPlayerId: playerId,
      logger: quietLogger,
      grantChannel: null,
      membership,
    });
    socket.inbound({
      kind: 'CampaignJoin',
      matchId: MATCH,
      ts: nowIso(),
      playerId,
      role: playerId === 'pid_gm' ? 'host' : 'guest',
      roomCode: 'ABC234',
    });
    await flush();
    expect(framesOf(socket, 'CampaignSnapshot')).toHaveLength(1);
    return socket;
  };
  jest.useFakeTimers();
  const gm = await seat('pid_gm');
  const guest = await seat('pid_guest');
  const friend = await seat('pid_friend');
  head.mockClear();
  read.mockClear();
  return { entry, other, membership, head, read, seat, gm, guest, friend };
}

const heard = (socket: MockWireSocket) =>
  framesOf(socket, 'CampaignEvent').map(({ event }) => event.sequence);
const spend = (intentId: string) =>
  ({
    kind: 'SpendFunds',
    campaignId: ID,
    intentId,
    payload: { amount: 1, reason: 'parts' },
  }) as const;
const isSeated = (playerId: string) =>
  createCampaignSessionMembershipPort().isActive(ID, MATCH, playerId);

it('tells the players of an idle host what the other process saved, once', async () => {
  const { entry, other, gm, guest, friend } = await table();
  await other.funds(900_000);
  await other.funds(800_000);
  await wait();

  expect(heard(guest)).toEqual([1, 2]);
  expect(heard(friend)).toEqual([1, 2]);
  expect(heard(gm)).toEqual([1, 2]);
  expect(entry.host.getState()).toEqual(
    replayCampaignEvents(ID, await other.log()),
  );

  await other.funds(700_000);
  await wait(5);
  expect(heard(guest)).toEqual([1, 2, 3]);
});

it('keeps what only the game master may see from the players', async () => {
  const { other, gm, guest } = await table();
  await other.funds(123_456, 'gm');
  await other.funds(700_000);
  await wait();

  expect(heard(gm)).toEqual([1, 2]);
  expect(heard(guest)).toEqual([2]);
  expect(JSON.stringify(guest.sent)).not.toContain('123456');
});

it('reads the head alone while nothing is new, and then only what is', async () => {
  const { entry, other, head, read } = await table();
  await wait(10);
  expect(head).toHaveBeenCalledTimes(10);
  expect(read).not.toHaveBeenCalled();

  for (let i = 0; i < 20; i += 1) await other.funds(900_000 - i);
  await wait();
  await other.funds(5);
  await wait();
  expect(read.mock.calls.map(([, from]) => from)).toEqual([1, 21]);
  expect(entry.host.getState().balance).toBe(5);
});

describe('a player the other process removed', () => {
  it.each([
    ['here first', false],
    ['there already', true],
  ])(
    'hears nothing it saved, with the seat taken %s',
    async (_name, already) => {
      const { entry, other, membership, guest, friend } = await table();
      const battles = jest.spyOn(getDefaultMatchStore(), 'listMatches');
      await other.funds(900_000);
      await other.remove('pid_guest');
      if (already)
        membership.revoke({
          campaignId: ID,
          sessionId: MATCH,
          participantId: 'pid_guest',
          revokedAt: nowIso(),
        });
      await other.funds(800_000);
      await wait();

      expect(isSeated('pid_guest')).toBe(false);
      expect(heard(guest)).toEqual([]);
      expect(guest.closes).toEqual([
        { code: 1008, reason: 'membership-revoked' },
      ]);
      expect(entry.syncSession.isParticipantAttached('pid_guest')).toBe(false);
      expect(battles).toHaveBeenCalledWith({ status: 'active' });
      expect(heard(friend)).toEqual([1, 2, 3]);
      expect(friend.closes).toEqual([]);

      const sent = guest.sent.length;
      await other.funds(700_000);
      await wait();
      expect(guest.sent).toHaveLength(sent);
      expect(heard(friend)).toEqual([1, 2, 3, 4]);
    },
  );

  it('loses the seat before anybody hears of it, or nobody hears', async () => {
    const { entry, other, membership, guest, friend } = await table();
    const revoke = jest.spyOn(membership, 'revoke').mockImplementation(() => {
      throw new Error('seats cannot be written');
    });
    await other.remove('pid_guest');
    await other.funds(800_000);
    await wait();
    expect(heard(friend)).toEqual([]);
    expect(entry.host.getState().balance).toBe(START);

    revoke.mockRestore();
    await wait(3);
    expect(isSeated('pid_guest')).toBe(false);
    expect(heard(guest)).toEqual([]);
    expect(heard(friend)).toEqual([1, 2]);
  });

  it('keeps a seat given after the removal', async () => {
    const { other, guest } = await table();
    await other.remove('pid_guest', '2020-01-01T00:00:00.000Z');
    await other.funds(800_000);
    await wait();

    expect(isSeated('pid_guest')).toBe(true);
    expect(guest.closes).toEqual([]);
    expect(heard(guest)).toEqual([1, 2]);
  });

  it('hears nothing either when a save here brings the removal', async () => {
    const { entry, other, guest, friend } = await table();
    await entry.host.adoptSavedCheckpoint(async () => {
      await other.remove('pid_guest');
      await other.funds(800_000);
    });

    expect(isSeated('pid_guest')).toBe(false);
    expect(heard(guest)).toEqual([]);
    expect(heard(friend)).toEqual([1, 2]);
  });
});

describe('a log that cannot be followed', () => {
  it('is read again by itself after a failure', async () => {
    const { other, head, read, guest } = await table();
    head.mockRejectedValueOnce(new Error('io'));
    read.mockRejectedValueOnce(new Error('io'));
    await other.funds(900_000);
    await wait(2);
    expect(heard(guest)).toEqual([]);

    await wait();
    expect(heard(guest)).toEqual([1]);
  });

  it('is asked once at a time', async () => {
    const { other, head, guest } = await table();
    const answer = Promise.withResolvers<number>();
    head.mockReturnValueOnce(answer.promise);
    await other.funds(900_000);
    await wait(10);
    expect(head).toHaveBeenCalledTimes(1);

    answer.resolve(1);
    await flush();
    expect(heard(guest)).toEqual([1]);
  });

  it('is not read for ever when it contradicts its digest', async () => {
    const { entry, other, read, guest } = await table();
    const { eventStore } = entry.host as unknown as {
      eventStore: JournalCampaignEventStore;
    };
    jest
      .spyOn(eventStore, 'getRecordedStateDigest')
      .mockResolvedValue('0'.repeat(64));
    await other.funds(900_000);
    await wait(120);
    const reads = read.mock.calls.length;
    expect(reads).toBeLessThan(10);

    await wait(600);
    expect(read).toHaveBeenCalledTimes(reads);
    expect(heard(guest)).toEqual([]);
  });

  it('is replayed from its start when the state here was the wrong one', async () => {
    const { entry, other, read, guest } = await table();
    const inner = entry.host as unknown as { state: object };
    inner.state = { ...inner.state, day: 99 };
    await other.funds(900_000);
    await wait(2);

    expect(read.mock.calls.map(([, from]) => from)).toEqual([1, 0]);
    expect(entry.host.getState()).toEqual(
      replayCampaignEvents(ID, await other.log()),
    );
    expect(heard(guest)).toEqual([1]);
  });
});

describe('a session that is over', () => {
  it('is not looked after any more', async () => {
    const { entry } = await table();
    const look = jest.spyOn(entry.host, 'followLog');
    registry.dispose(MATCH);
    await wait(30);
    expect(look).not.toHaveBeenCalled();
  });

  it('is told nothing once it closes during the read', async () => {
    const { entry, other, head, read, gm, guest } = await table();
    const events = await other.funds(900_000);
    const answer = Promise.withResolvers<typeof events>();
    read.mockReturnValueOnce(answer.promise);
    await wait();
    expect(read).toHaveBeenCalledTimes(1);

    registry.dispose(MATCH);
    answer.resolve(events);
    await flush();
    head.mockClear();
    const look = jest.spyOn(entry.host, 'followLog');
    entry.connect();
    await wait(30);
    expect(look).not.toHaveBeenCalled();

    expect(heard(gm)).toEqual([]);
    expect(heard(guest)).toEqual([]);
    expect(entry.host.getState().balance).toBe(START);
    expect(head).not.toHaveBeenCalled();
  });

  it('applies no removal once it closes during the read', async () => {
    const { other, read } = await table();
    const events = await other.remove('pid_guest');
    const answer = Promise.withResolvers<typeof events>();
    read.mockReturnValueOnce(answer.promise);
    await wait();
    registry.dispose(MATCH);
    answer.resolve(events);
    await flush();

    expect(isSeated('pid_guest')).toBe(true);
  });
});

it('looks only while somebody is connected', async () => {
  const { other, head, seat, gm, guest, friend } = await table();
  gm.close();
  guest.close();
  await wait(3);
  expect(head).toHaveBeenCalledTimes(3);
  friend.close();
  head.mockClear();
  await wait(30);
  expect(head).not.toHaveBeenCalled();

  const back = await seat('pid_gm');
  await other.funds(900_000);
  await wait();
  expect(heard(back)).toEqual([1]);
});

it('reads the whole log again after a failed save of its own', async () => {
  const { entry, read, guest } = await table();
  const { eventStore } = entry.host as unknown as {
    eventStore: JournalCampaignEventStore;
  };
  const append = eventStore.appendCommandBatch;
  jest
    .spyOn(eventStore, 'appendCommandBatch')
    .mockImplementationOnce(async (...order) => {
      await append(...order);
      throw new Error('io');
    });
  await entry.host.applyHostIntent(spend('unsure')).catch(() => undefined);
  await wait();
  expect(read.mock.calls.map(([, from]) => from)).toEqual([0]);
  expect(heard(guest)).toEqual([1]);
});

it('leaves a log in memory alone, which no other process can write', async () => {
  resetSQLiteService();
  const entry = await registry.register(MATCH, {
    campaignId: ID,
    hostPlayerId: 'pid_gm',
    roomCode: 'ABC234',
    state: state(),
  });
  expect(entry.eventStoreDurability).not.toBe('journal');
  jest.useFakeTimers();
  const look = jest.spyOn(entry.host, 'followLog');
  entry.connect();
  await wait(5);
  expect(look).not.toHaveBeenCalled();
});

it('tells of an order once when an earlier one in its batch was lost', async () => {
  const { entry, other, guest } = await table();
  const { eventStore } = entry.host as unknown as {
    eventStore: JournalCampaignEventStore;
  };
  jest
    .spyOn(eventStore, 'appendCommandBatch')
    .mockRejectedValueOnce(new Error('io'));
  await entry.host.runBatchExclusive(async ({ applyHostIntent }) => {
    await applyHostIntent(spend('lost')).catch(() => undefined);
    await applyHostIntent(spend('kept'));
  });
  await other.funds(5);
  await wait(3);

  expect(heard(guest)).toEqual([1, 2]);
});
