/**
 * A finished co-op battle whose signed record is damaged has no result to
 * count, so it keeps neither the end of its session nor a new session waiting.
 * A result that only could not be saved or read still does: a real campaign,
 * real mission matches and both databases.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';

import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import matchRoute from '@/pages/api/multiplayer/matches/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

import { _resetCampaignHostRegistry } from '../CampaignHostRegistry';
import { saveCoopRecord } from '../coopCampaignRecord';
import { readCoopMissionOutcome } from '../coopMissionOutcome';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
  getMatchHostRegistry,
} from '../MatchHostRegistry';
import { missionRequest } from './coopMissionCreate.fixture';
import { openRouteFixture, post } from './coopMissionCreate.harness';
import { campaignBody, type Fixture, launch } from './settleCoopBattle.harness';

const PILOT = 'pilot-unit-guest';
const environment = { ...process.env };

let fixture: Fixture;

const main = () => getSQLiteService().getDatabase();
const matches = () => fixture.store.getDatabase();
const counted = () => campaignBody(fixture).processedBattleIds ?? [];
const session = () => fixture.store.getMatchMeta(fixture.entry.matchId);
const earned = () =>
  campaignBody(fixture).rosterProjection?.pilots.find(
    ({ pilotId }) => pilotId === PILOT,
  )?.campaignXpEarned;
const vaultXp = () =>
  main()
    .prepare('SELECT total_xp_earned FROM pilots WHERE id = ?')
    .pluck()
    .get(PILOT);

/** Pilots are written before the campaign: without them, nothing is. */
const fillDisk = (table: 'campaigns' | 'pilots' = 'campaigns') =>
  main().exec(`CREATE TRIGGER full BEFORE UPDATE ON ${table}
    BEGIN SELECT RAISE(ABORT, 'the disk is full'); END;`);
const freeDisk = () => main().exec('DROP TRIGGER full');

/** What the server held in memory is gone. */
function stop(): void {
  _resetCampaignHostRegistry();
  _resetMatchHostRegistry();
}

async function restart(): Promise<void> {
  stop();
  await bootstrapMultiplayerServer();
}

/** Launches a battle and ends it while `table` cannot be written. */
async function fightUncounted(
  table: 'campaigns' | 'pilots' = 'pilots',
): Promise<string> {
  const request = missionRequest(fixture.entry);
  const matchId = await launch({ ...fixture, request });
  const host = getMatchHostRegistry().get(matchId);
  assert.ok(host);
  fillDisk(table);
  await host.handleIntent(
    {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId: fixture.host.playerId,
      intentId: `finish-${matchId}`,
      intent: { kind: 'Concede', side: GameSide.Player },
    },
    'host-connection',
    fixture.host.playerId,
  );
  freeDisk();
  assert.equal((await fixture.store.getMatchMeta(matchId)).status, 'completed');
  assert.ok(!counted().includes(matchId));
  return matchId;
}

/** Damages the first entry of a record; the returned call restores it. */
function damage(matchId: string, column = 'digest', value = 'bad'): () => void {
  const where = 'WHERE match_id = ? AND sequence = 0';
  const kept: unknown = matches()
    .prepare(`SELECT ${column} FROM mp_match_events ${where}`)
    .pluck()
    .get(matchId);
  const write = matches().prepare(
    `UPDATE mp_match_events SET ${column} = ? ${where}`,
  );
  write.run(value, matchId);
  return () => void write.run(kept, matchId);
}

const stored = (matchId: string) =>
  matches()
    .prepare('SELECT * FROM mp_match_events WHERE match_id = ?')
    .all(matchId);

async function end(): Promise<number> {
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'DELETE',
    query: { id: fixture.entry.matchId },
    headers: {
      host: '127.0.0.1:3639',
      authorization: `Bearer ${fixture.host.wireToken}`,
    },
  });
  await matchRoute(req, res);
  return res.statusCode;
}

async function saveBody(change: Partial<SerializedCampaignBody>) {
  const read = readCampaign(fixture.entry.campaignId);
  assert.ok(read.kind === 'ok');
  const { record } = read;
  await saveCoopRecord(record, { ...record.body, ...change }, nowIso());
}

/** What the session's battles left: these ones counted, each once. */
function expectCounted(matchIds: readonly string[]): void {
  expect(counted()).toEqual(matchIds);
  expect(vaultXp() ?? 0).toBe(earned());
  if (matchIds.length > 0) expect(earned()).toBeGreaterThan(0);
  else expect(earned()).toBe(0);
}

const WAYS = [
  ['its host ends it', end, 200],
  [
    'its host ends it after a restart',
    async () => {
      await restart();
      return end();
    },
    200,
  ],
  [
    'a new session replaces it after a stop',
    async () => {
      stop();
      return (await post(fixture.vessel, fixture.host)).status;
    },
    201,
  ],
] as const;

beforeEach(async () => {
  jest.spyOn(logger, 'error').mockImplementation(() => undefined);
  fixture = await openRouteFixture();
  main()
    .prepare(
      `INSERT INTO pilots (id, name, type, status, gunnery, piloting, rank, created_at, updated_at)
       VALUES (?, 'Ada', 'persistent', 'active', 4, 5, 'MechWarrior', ?, ?)`,
    )
    .run(PILOT, nowIso(), nowIso());
  process.env.MULTIPLAYER_STORE = 'durable';
  process.env.MULTIPLAYER_DB_PATH = fixture.matchPath;
});

afterEach(async () => {
  jest.restoreAllMocks();
  await fixture.close();
  process.env = { ...environment };
});

describe.each(WAYS)('a session is over when %s', (_name, close, done) => {
  it('with a damaged battle, which stays as it is and never counts', async () => {
    const matchId = await fightUncounted();
    damage(matchId);
    const before = stored(matchId);

    expect(await close()).toBe(done);

    expect((await session()).coopSessionEndedAt).toEqual(expect.any(String));
    expectCounted([]);
    expect(stored(matchId)).toEqual(before);
  });

  it('with a damaged and a good battle, once the good one counts', async () => {
    const damaged = await fightUncounted();
    damage(damaged);
    const good = await fightUncounted();
    expect(good).not.toBe(damaged);

    fillDisk();
    expect(await close()).toBe(409);
    expect((await session()).coopSessionEndedAt).toBeUndefined();
    freeDisk();
    expect(await close()).toBe(done);

    expectCounted([good]);
    const xp = earned();
    await restart();
    expectCounted([good]);
    expect(earned()).toBe(xp);
  });

  it('with a corrected result, only once that one counts', async () => {
    const matchId = await fightUncounted();
    const fought = await readCoopMissionOutcome(
      fixture.store,
      await fixture.store.getMatchMeta(matchId),
    );
    assert.ok(fought);
    await saveBody({ pendingBattleOutcomes: [fought] });
    damage(matchId);

    fillDisk();
    expect(await close()).toBe(409);
    freeDisk();
    expect(await close()).toBe(done);

    expectCounted([matchId]);
    expect(campaignBody(fixture).pendingBattleOutcomes ?? []).toEqual([]);
  });
});

it('leaves the experience a failed count had already given as it was', async () => {
  const damaged = await fightUncounted('campaigns');
  damage(damaged);
  const given = vaultXp();
  expect(given).toBeGreaterThan(0);

  // The next battle that counts gives it no second time.
  const good = await fightUncounted();
  expect(await end()).toBe(200);

  expectCounted([good]);
  expect(vaultXp()).toBe(given);
});

it('ends a replaced session whose invite had expired, so nothing counts later', async () => {
  const matchId = await fightUncounted();
  const restore = damage(matchId);
  await fixture.store.closeMatch(fixture.entry.matchId);
  stop();

  expect((await post(fixture.vessel, fixture.host)).status).toBe(201);
  expect((await session()).coopSessionEndedAt).toEqual(expect.any(String));
  restore();
  await restart();

  expectCounted([]);
});

it('waits for a battle whose record cannot be read now', async () => {
  const matchId = await fightUncounted();
  const { store } = fixture;
  const fail = () => {
    throw new Error('database is locked');
  };
  const reads = [
    jest.spyOn(store, 'checkMatchRecord').mockImplementation(fail),
    jest.spyOn(store, 'recheckMatchRecord').mockImplementation(fail),
  ];

  expect(await end()).toBe(409);
  reads.forEach((read) => read.mockRestore());
  expect(await end()).toBe(200);

  expectCounted([matchId]);
});

it('takes a result a browser sent without its log for no correction', async () => {
  const matchId = await fightUncounted();
  const fought = await readCoopMissionOutcome(
    fixture.store,
    await fixture.store.getMatchMeta(matchId),
  );
  assert.ok(fought);
  await saveBody({
    pendingBattleOutcomes: [
      {
        ...fought,
        report: { ...fought.report, log: [] },
        unreadableLog: 'packed-text-1:cut',
      },
    ],
  });
  damage(matchId);

  expect(await end()).toBe(200);
  expectCounted([]);
});

it('counts a record restored before the end, and none restored after it', async () => {
  const first = await fightUncounted();
  const restoreFirst = damage(first);
  const second = await fightUncounted();
  const restoreSecond = damage(second);
  restoreFirst();

  expect(await end()).toBe(200);
  expectCounted([first]);
  restoreSecond();
  expect(fixture.store.checkMatchRecord(second).kind).toBe('intact');
  await restart();

  expectCounted([first]);
});
