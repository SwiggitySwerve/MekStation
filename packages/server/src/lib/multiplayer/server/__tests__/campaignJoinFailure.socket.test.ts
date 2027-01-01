/**
 * A join that fails, is overtaken or outlives its session leaves nothing
 * listening to the campaign. Over the real sockets, host and SQLite journal.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import { nowIso } from '@/types/multiplayer/Protocol';

import type { ICampaignSessionMembershipPort } from '../bindCampaignSyncConnection';
import type { ICampaignHostRegistryEntry } from '../CampaignHostRegistry';

import { bindCampaignSyncConnection } from '../bindCampaignSyncConnection';
import { CampaignHostRegistry } from '../CampaignHostRegistry';
import {
  MockWireSocket,
  quietLogger,
} from './campaignGrantChannel.test-helpers';

const CAMPAIGN_ID = 'campaign-join-failure';
const MATCH_ID = 'match-join-failure';

let dir: string;
let registry: CampaignHostRegistry;
let entry: ICampaignHostRegistryEntry;
let gm: MockWireSocket;

const flush = async (): Promise<void> => {
  for (let i = 0; i < 600; i += 1) await Promise.resolve();
};
/** What listens to the host's commits right now. */
const listeners = (): number =>
  (entry.host as unknown as { subscribers: ReadonlySet<unknown> }).subscribers
    .size;
const connect = async (
  playerId: string,
  membership?: ICampaignSessionMembershipPort,
): Promise<MockWireSocket> => {
  const socket = new MockWireSocket();
  await bindCampaignSyncConnection({
    socket,
    registry,
    matchId: MATCH_ID,
    verifiedPlayerId: playerId,
    logger: quietLogger,
    grantChannel: null,
    membership,
  });
  return socket;
};
const join = (
  socket: MockWireSocket,
  playerId: string,
  extra: { lastSeq?: number; guestViews?: true } = {},
): void =>
  socket.inbound({
    kind: 'CampaignJoin',
    matchId: MATCH_ID,
    ts: nowIso(),
    playerId,
    role: playerId === 'pid_gm' ? 'host' : 'guest',
    roomCode: 'ABC234',
    ...extra,
  });
const readLog = () => jest.spyOn(entry.host.getEventLog(), 'getCampaignEvents');
/** Makes read number `nth` of the log from here on wait, or fail. */
const onRead = (nth: number, before: () => Promise<void>): void => {
  const log = entry.host.getEventLog();
  const read = log.getCampaignEvents;
  let reads = 0;
  readLog().mockImplementation(async (...args) => {
    reads += 1;
    if (reads === nth) await before();
    return read.apply(log, args);
  });
};
const spend = (intentId: string) =>
  entry.host.applyHostIntent({
    kind: 'SpendFunds',
    campaignId: CAMPAIGN_ID,
    intentId,
    payload: { amount: 10, reason: 'Ammo' },
  });

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'join-failure-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'j.db') }).initialize();
  registry = new CampaignHostRegistry();
  entry = await registry.register(MATCH_ID, {
    campaignId: CAMPAIGN_ID,
    hostPlayerId: 'pid_gm',
    roomCode: 'ABC234',
    state: { ...createEmptyCampaignState(CAMPAIGN_ID), balance: 1_000 },
  });
  gm = await connect('pid_gm');
  join(gm, 'pid_gm');
  await flush();
  await spend('first');
});
afterEach(async () => {
  registry.dispose(MATCH_ID);
  resetSQLiteService();
  jest.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe('a join that does not come through', () => {
  it.each([
    ['a join', 1, {}],
    ['a join, at the tail', 2, {}],
    ['a join with view receipts', 2, { guestViews: true }],
    ['a rejoin with view receipts', 1, { lastSeq: 0, guestViews: true }],
    ['a resync', 1, { lastSeq: 0 }],
  ] as const)(
    '%s that cannot read the log leaves no listener, and the next works',
    async (_name, nth, extra) => {
      const before = listeners();
      const socket = await connect('pid_guest');
      onRead(nth, () => Promise.reject(new Error('read failed')));
      join(socket, 'pid_guest', extra);
      await flush();
      expect(socket.closes).toEqual([
        { code: 1008, reason: 'dispatch-failed' },
      ]);
      expect(listeners()).toBe(before);
      expect(entry.syncSession.isParticipantAttached('pid_guest')).toBe(false);
      jest.restoreAllMocks();

      const again = await connect('pid_guest');
      join(again, 'pid_guest', { lastSeq: 0 });
      await flush();
      again.sent.length = 0;
      await spend('second');
      await flush();
      expect(again.sent.map(({ kind }) => kind)).toEqual(['CampaignEvent']);
      again.close();
      await flush();
      expect(listeners()).toBe(before);
    },
  );

  it('an earlier join that is answered after the socket closed attaches nothing', async () => {
    const before = listeners();
    const socket = await connect('pid_guest');
    let answer!: () => void;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    onRead(1, () => held);
    join(socket, 'pid_guest');
    await flush();
    join(socket, 'pid_guest');
    await flush();
    socket.close();
    await flush();
    answer();
    await flush();
    expect(entry.syncSession.isParticipantAttached('pid_guest')).toBe(false);
    expect(listeners()).toBe(before);
  });

  it('a join answered after its session ended attaches nothing', async () => {
    const socket = await connect('pid_guest');
    let answer!: () => void;
    const held = new Promise<void>((resolve) => {
      answer = resolve;
    });
    onRead(1, () => held);
    join(socket, 'pid_guest');
    await flush();
    // Closes every socket of the session, and its host.
    registry.stopUnsettled(MATCH_ID, 'not-settled');
    await flush();
    expect(socket.readyState).toBe(3);
    answer();
    await flush();
    expect(entry.syncSession.isParticipantAttached('pid_guest')).toBe(false);
    expect(listeners()).toBe(0);
  });
});

describe('a join that waited for the game master', () => {
  it('tells its connection that it failed, and the next join works', async () => {
    const member = {
      isActive: () => true,
      isRevoked: () => false,
      bind: () => ({ kind: 'bound' }),
    } as unknown as ICampaignSessionMembershipPort;
    const before = listeners();
    gm.close();
    await flush();
    const guest = await connect('pid_guest', member);
    join(guest, 'pid_guest');
    await flush();
    expect(guest.sent.map(({ kind }) => kind)).toEqual(['MatchPaused']);

    // The guest's join is the first to read the log once the pause is over.
    onRead(1, () => Promise.reject(new Error('disk /srv/private is full')));
    const back = await connect('pid_gm');
    join(back, 'pid_gm');
    await flush();
    expect(back.readyState).toBe(1);
    expect(guest.sent.slice(1)).toEqual([
      expect.objectContaining({
        kind: 'Error',
        code: 'INTERNAL_ERROR',
        reason: 'dispatch-failed',
      }),
      expect.objectContaining({ kind: 'Close', reason: 'dispatch-failed' }),
    ]);
    expect(guest.closes).toEqual([{ code: 1008, reason: 'dispatch-failed' }]);
    expect(entry.syncSession.isParticipantAttached('pid_guest')).toBe(false);
    expect(listeners()).toBe(before);

    const again = await connect('pid_guest', member);
    join(again, 'pid_guest');
    await flush();
    expect(again.sent.at(-1)?.kind).toBe('MatchResumed');
  });
});
