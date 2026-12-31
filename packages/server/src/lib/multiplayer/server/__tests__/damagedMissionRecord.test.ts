/**
 * A finished co-op battle whose signed record is damaged has no result to
 * count, so it keeps neither the end of its session nor a new session waiting.
 * A result that only could not be saved or read still does: a real campaign,
 * real mission matches and both databases.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import Database from 'better-sqlite3';
import { createMocks, type Body } from 'node-mocks-http';
import assert from 'node:assert/strict';

import type { ICampaignRepairResponse } from '@/types/campaign/CampaignRepair';
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';

import repairRoute from '@/pages/api/campaigns/[id]/repair';
import matchRoute from '@/pages/api/multiplayer/matches/[id]';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import {
  GameEventType,
  GameSide,
} from '@/types/gameplay/GameSessionInterfaces';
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
import { readMatchServerWork } from '../matchServerWork';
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

/** Damages the names a record begins with; the returned call restores them. */
function damageHeader(matchId: string, value = '{'): () => void {
  const kept: unknown = matches()
    .prepare('SELECT header_json FROM mp_match_records WHERE match_id = ?')
    .pluck()
    .get(matchId);
  assert.ok(kept);
  const write = matches().prepare(
    'UPDATE mp_match_records SET header_json = ? WHERE match_id = ?',
  );
  write.run(value, matchId);
  return () => void write.run(kept, matchId);
}

/** Makes the event that ended a battle unreadable; the call restores it. */
function damageEnding(matchId: string, value = '{'): () => void {
  const ending = matches()
    .prepare(
      `SELECT sequence, event_json AS json FROM mp_match_events
        WHERE match_id = ? AND json_extract(event_json, '$.type') = ?`,
    )
    .get(matchId, GameEventType.GameEnded) as
    | { readonly sequence: number; readonly json: string }
    | undefined;
  assert.ok(ending);
  const write = matches().prepare(
    'UPDATE mp_match_events SET event_json = ? WHERE match_id = ? AND sequence = ?',
  );
  write.run(value, matchId, ending.sequence);
  return () => void write.run(ending.json, matchId, ending.sequence);
}

/** Takes the event that ended a battle out of the store. */
function dropEnding(matchId: string): void {
  const { changes } = matches()
    .prepare(
      `DELETE FROM mp_match_events
        WHERE match_id = ? AND json_extract(event_json, '$.type') = ?`,
    )
    .run(matchId, GameEventType.GameEnded);
  assert.equal(changes, 1);
}

/** Endings the store can read, or miss, without finding that a battle ended. */
const LOST_ENDINGS = [
  ['no ending', dropEnding],
  ['an ending that reads {}', (id: string) => void damageEnding(id, '{}')],
] as const;

/** The result as it was fought waits on the campaign, as a corrected one does. */
async function correct(matchId: string, change: object = {}): Promise<void> {
  const fought = await readCoopMissionOutcome(
    fixture.store,
    await fixture.store.getMatchMeta(matchId),
  );
  assert.ok(fought);
  await saveBody({ pendingBattleOutcomes: [{ ...fought, ...change }] });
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

/** Stored events the server cannot read: cut short, and without an event. */
const UNREADABLE = ['{"type":', 'null', '[]'] as const;

/** A battle from before battles were signed. */
const unsign = (matchId: string) =>
  matches()
    .prepare('DELETE FROM mp_match_records WHERE match_id = ?')
    .run(matchId);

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

  it.each(UNREADABLE)(
    'with a battle whose event reads %s, which stays as it is',
    async (event) => {
      const matchId = await fightUncounted();
      damage(matchId, 'event_json', event);
      const before = stored(matchId);

      expect(await close()).toBe(done);

      expect((await session()).coopSessionEndedAt).toEqual(expect.any(String));
      expectCounted([]);
      expect(stored(matchId)).toEqual(before);
    },
  );

  it('with a battle whose record has an unreadable header', async () => {
    damageHeader(await fightUncounted());

    expect(await close()).toBe(done);

    expect((await session()).coopSessionEndedAt).toEqual(expect.any(String));
    expectCounted([]);
  });

  it('with a battle whose ending is unreadable and was not corrected', async () => {
    damageEnding(await fightUncounted());

    expect(await close()).toBe(done);
    expectCounted([]);
  });

  it('with an unreadable and a good battle, once the good one counts', async () => {
    const unreadable = await fightUncounted();
    // The mission is only fought again past a battle that has no result.
    damage(unreadable);
    const good = await fightUncounted();
    damage(unreadable, 'event_json', '{');

    fillDisk();
    expect(await close()).toBe(409);
    expect((await session()).coopSessionEndedAt).toBeUndefined();
    freeDisk();
    expect(await close()).toBe(done);

    expectCounted([good]);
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

  it.each([
    ['a damaged entry', damage],
    ['an unreadable event', (id: string) => damage(id, 'event_json', '{')],
    ['an unreadable header', damageHeader],
    ['an unreadable ending', damageEnding],
    ['an ending without an event', (id: string) => damageEnding(id, 'null')],
    ...LOST_ENDINGS,
  ] as const)(
    'with a corrected result and %s, only once that one counts',
    async (_kind, harm) => {
      const matchId = await fightUncounted();
      await correct(matchId);
      harm(matchId);

      fillDisk();
      expect(await close()).toBe(409);
      freeDisk();
      expect(await close()).toBe(done);

      expectCounted([matchId]);
      expect(campaignBody(fixture).pendingBattleOutcomes ?? []).toEqual([]);
    },
  );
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

describe('an unreadable record', () => {
  it('does not discard an unsigned event that only SQLite finds too deep', async () => {
    const matchId = await fightUncounted();
    unsign(matchId);
    const event = `{"note":${'['.repeat(1002)}0${']'.repeat(1002)}}`;
    const restore = damage(matchId, 'event_json', event);

    expect(await end()).toBe(409);
    restore();
    expect(await end()).toBe(200);
    expectCounted([matchId]);
  });

  it.each(UNREADABLE)(
    'keeps no session open in a battle that was never signed: %s',
    async (event) => {
      const matchId = await fightUncounted();
      unsign(matchId);
      damage(matchId, 'event_json', event);

      expect(await end()).toBe(200);
      expectCounted([]);
    },
  );

  it('counts when it is restored before the end', async () => {
    const matchId = await fightUncounted();
    const restore = [damage(matchId, 'event_json', '{'), damageHeader(matchId)];
    restore.forEach((undo) => undo());

    expect(await end()).toBe(200);
    expectCounted([matchId]);
  });

  it.each(['signed event', 'unsigned event', 'header', 'ending'])(
    'is not concluded from a failed read: %s',
    async (kind) => {
      const matchId = await fightUncounted();
      if (kind === 'unsigned event') unsign(matchId);
      const restore =
        kind === 'header'
          ? damageHeader(matchId)
          : kind === 'ending'
            ? damageEnding(matchId)
            : damage(matchId, 'event_json', '{');
      const db = matches();
      const prepare = db.prepare.bind(db);
      const locked = jest.spyOn(db, 'prepare').mockImplementation(((
        sql: string,
      ) => {
        if (/SELECT[^(]*event_json[^(]*FROM mp_match_events/.test(sql))
          throw new Database.SqliteError('database is locked', 'SQLITE_BUSY');
        return prepare(sql);
      }) as typeof db.prepare);

      expect(await end()).toBe(409);
      expect((await session()).coopSessionEndedAt).toBeUndefined();
      locked.mockRestore();
      restore();
      expect(await end()).toBe(200);
      expectCounted([matchId]);
    },
  );

  it('does not end the session while the save needs a newer version', async () => {
    const matchId = await fightUncounted();
    damage(matchId, 'event_json', '{');
    damageHeader(matchId);
    main()
      .prepare('UPDATE campaigns SET schema_version = 99 WHERE id = ?')
      .run(fixture.entry.campaignId);

    expect(await end()).toBe(409);
    expect((await session()).coopSessionEndedAt).toBeUndefined();
  });
});

it.each([
  ['no record', unsign],
  ['an empty header', (id: string) => damageHeader(id, '')],
])('waits for a readable battle with %s', async (_kind, change) => {
  const matchId = await fightUncounted();
  change(matchId);

  fillDisk();
  expect(await end()).toBe(409);
  freeDisk();
  expect(await end()).toBe(200);
  expectCounted([matchId]);
});

it('waits for a readable battle while its journal disagrees', async () => {
  const matchId = await fightUncounted();
  const move = main().prepare(
    `UPDATE event_journal_stream_heads
        SET stream_revision = stream_revision + ?
      WHERE stream_type = 'match' AND stream_id = ?`,
  );
  expect(move.run(1, matchId).changes).toBe(1);

  expect(await end()).toBe(409);
  expect((await session()).coopSessionEndedAt).toBeUndefined();
  move.run(-1, matchId);
  expect(await end()).toBe(200);
  expectCounted([matchId]);
});

describe.each(LOST_ENDINGS)('a finished battle with %s', (_kind, lose) => {
  /** Whether a start has work, once no replay is left to save. */
  const startsWithWork = async (): Promise<boolean> => {
    for (const { matchId } of await fixture.store.listMatches())
      fixture.store.replayMarks.markNothingToSave(matchId);
    stop();
    return readMatchServerWork(main()).first;
  };

  it('has its corrected result counted by a start', async () => {
    const matchId = await fightUncounted();
    await correct(matchId);
    lose(matchId);

    expect(await startsWithWork()).toBe(true);
    await restart();
    expectCounted([matchId]);
  });

  it('has its corrected result counted before an expired session is replaced', async () => {
    const matchId = await fightUncounted();
    await correct(matchId);
    lose(matchId);
    await fixture.store.closeMatch(fixture.entry.matchId);
    stop();

    expect((await post(fixture.vessel, fixture.host)).status).toBe(201);
    expectCounted([matchId]);
    expect((await session()).coopSessionEndedAt).toEqual(expect.any(String));
  });

  it.each([
    ['nothing', undefined],
    ['a result that lost its log', { unreadableLog: 'packed-text-1:cut' }],
    ['a correction of another battle', { matchId: 'another-battle' }],
  ])('gives a start no work while %s waits', async (_waiting, change) => {
    const matchId = await fightUncounted();
    if (change) await correct(matchId, change);
    unsign(matchId);
    lose(matchId);

    expect(await startsWithWork()).toBe(false);
    expect(await end()).toBe(200);
    expectCounted([]);
  });
});

describe('a repair of a campaign with a waiting battle', () => {
  const ask = async (method: 'GET' | 'POST', body?: object) => {
    const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
      method,
      query: { id: fixture.entry.campaignId },
      headers: { host: '127.0.0.1:3639' },
      body: body as Body,
    });
    await repairRoute(req, res);
    return {
      status: res.statusCode,
      body: res._getJSONData() as Partial<ICampaignRepairResponse>,
    };
  };
  const shownNow = () => {
    const read = readCampaign(fixture.entry.campaignId);
    assert.ok(read.kind === 'ok');
    return { source: 'record', version: read.record.version };
  };
  const campaigns = () =>
    main().prepare('SELECT COUNT(*) FROM campaigns').pluck().get();

  /** Fails only the `nth` read of the log in `work`; whether it came to it. */
  async function failRead(nth: number, work: () => Promise<unknown>) {
    const db = main();
    const prepare = db.prepare.bind(db);
    let reads = 0;
    const locked = jest.spyOn(db, 'prepare').mockImplementation(((
      sql: string,
    ) => {
      if (/FROM event_journal_/.test(sql) && ++reads === nth)
        throw new Database.SqliteError('database is locked', 'SQLITE_BUSY');
      return prepare(sql);
    }) as typeof db.prepare);
    try {
      await work();
      return reads >= nth;
    } finally {
      locked.mockRestore();
    }
  }

  it('keeps the room, and the battle counts once, whichever read of its log fails', async () => {
    const matchId = await fightUncounted();
    stop();
    const before = campaigns();
    let shown: Awaited<ReturnType<typeof ask>> | undefined;
    let answer: typeof shown;
    let nth = 1;
    // Until a preview of the sound campaign makes no read number `nth`.
    while (
      await failRead(nth, async () => {
        shown = await ask('GET');
      })
    ) {
      await failRead(nth, async () => {
        answer = await ask('POST', shownNow());
      });
      expect((await session()).coopSessionEndedAt).toBeUndefined();
      expect([shown?.status, answer?.status]).toEqual([500, 500]);
      nth += 1;
    }
    expect(nth).toBeGreaterThan(3);
    // The campaign is sound once its log can be read.
    expect(await ask('GET')).toEqual({ status: 200, body: { repair: null } });
    expect((await ask('POST', shownNow())).status).toBe(404);
    expect((await session()).coopSessionEndedAt).toBeUndefined();
    expect(campaigns()).toBe(before);

    await restart();
    expectCounted([matchId]);
    const xp = earned();
    expect(await end()).toBe(200);
    await restart();
    expectCounted([matchId]);
    expect(earned()).toBe(xp);
  });

  it.each([
    [
      'is missing',
      [
        'DELETE FROM event_journal_events',
        'DELETE FROM event_journal_stream_heads',
      ],
    ],
    ['lost its end', ['DELETE FROM event_journal_stream_heads']],
    [
      'was changed',
      [
        `UPDATE event_journal_stream_heads SET event_digest = '${'0'.repeat(64)}'`,
      ],
    ],
  ])('ends the room when the log %s', async (_kind, harms) => {
    await fightUncounted();
    stop();
    main().pragma('foreign_keys = OFF');
    main().exec('DROP TRIGGER event_journal_events_no_delete');
    for (const harm of harms) {
      const { changes } = main()
        .prepare(`${harm} WHERE stream_type = 'campaign' AND stream_id = ?`)
        .run(fixture.entry.campaignId);
      expect(changes).toBeGreaterThan(0);
    }

    const { body } = await ask('GET');
    expect(body.repair).toMatchObject({ damage: 'history', save: shownNow() });
    expect((await session()).coopSessionEndedAt).toBeUndefined();
    expect((await ask('POST', shownNow())).status).toBe(200);
    expect((await session()).coopSessionEndedAt).toEqual(expect.any(String));
    expectCounted([]);
  });
});

describe('a battle whose ending is unreadable', () => {
  it('has its corrected result counted once by a start that can save it', async () => {
    const matchId = await fightUncounted();
    await correct(matchId);
    damageEnding(matchId);
    const hasWork = () => readMatchServerWork(main()).first;

    fillDisk('pilots');
    await restart();
    expectCounted([]);
    freeDisk();
    stop();
    expect(hasWork()).toBe(true);
    await restart();

    expectCounted([matchId]);
    const xp = earned();
    expect(await end()).toBe(200);
    await restart();
    expectCounted([matchId]);
    expect(earned()).toBe(xp);
  });

  it('waits for no result that lost its log', async () => {
    const matchId = await fightUncounted();
    await correct(matchId, { unreadableLog: 'packed-text-1:cut' });
    damageEnding(matchId);

    expect(await end()).toBe(200);
    expectCounted([]);
  });

  it('waits for no correction of another battle', async () => {
    const matchId = await fightUncounted();
    await correct(matchId, { matchId: 'another-battle' });
    damageEnding(matchId);

    expect(await end()).toBe(200);
    expectCounted([]);
    expect(campaignBody(fixture).pendingBattleOutcomes).toHaveLength(1);
  });

  it('waits while the save needs a newer version', async () => {
    const matchId = await fightUncounted();
    await correct(matchId);
    damageEnding(matchId);
    main()
      .prepare('UPDATE campaigns SET schema_version = 99 WHERE id = ?')
      .run(fixture.entry.campaignId);

    expect(await end()).toBe(409);
    expect((await session()).coopSessionEndedAt).toBeUndefined();
  });
});

it.each([
  ['readable events', () => undefined],
  ['an unreadable event', (id: string) => damage(id, 'event_json', '{')],
  [
    'an unsigned event without a type',
    (id: string) => {
      unsign(id);
      damage(id, 'event_json', '{}');
    },
  ],
])(
  'ends with a battle closed before its end, with %s',
  async (_kind, change) => {
    const matchId = await launch({
      ...fixture,
      request: missionRequest(fixture.entry),
    });
    await fixture.store.closeMatch(matchId);
    change(matchId);

    expect(await end()).toBe(200);
    expectCounted([]);
  },
);
