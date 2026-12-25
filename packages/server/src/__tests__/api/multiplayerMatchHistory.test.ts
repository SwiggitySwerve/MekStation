/**
 * Match History over HTTP with a real durable match store, real bearer
 * tokens, real battles and a real replay index: who sees a finished battle,
 * who may delete it, and what is left afterwards.
 */
import type { NextApiRequest, NextApiResponse } from 'next';

import crypto, { generateKeyPairSync, sign } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchHistory } from '@/lib/multiplayer/matchHistoryTypes';
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IPlayerToken } from '@/types/multiplayer/Player';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import { canonicalTokenPayload } from '@/lib/multiplayer/server/auth';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import { occupySeat } from '@/lib/multiplayer/server/lobby/lobbyStateMachine';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
} from '@/lib/multiplayer/server/MatchHostRegistry';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { derivePlayerId } from '@/lib/multiplayer/server/playerIdFromPublicKey';
import { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';
import deleteHandler from '@/pages/api/multiplayer/history/[id]';
import historyHandler from '@/pages/api/multiplayer/history/index';
import matchHandler from '@/pages/api/multiplayer/matches/[id]';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { GameSide, type IGameUnit } from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { encodeTokenForWire } from '@/types/multiplayer/Player';
import { type IIntent, nowIso } from '@/types/multiplayer/Protocol';
import { logger } from '@/utils/logger';

// The identity vault is not set up here; a restart reads player names from it.
jest.mock('@/lib/multiplayer/server/restorePlayerNames', () => ({
  restorePlayerNames: jest.fn().mockResolvedValue(undefined),
}));

/** A player with a real Ed25519 identity and bearer token. */
function identity(displayName: string) {
  const keys = generateKeyPairSync('ed25519');
  const raw = Buffer.from(
    keys.publicKey.export({ format: 'jwk' }).x!,
    'base64url',
  );
  const playerId = derivePlayerId(raw);
  const payload = {
    playerId,
    issuedAt: new Date().toISOString(),
    expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  };
  const token: IPlayerToken = {
    ...payload,
    publicKey: raw.toString('base64'),
    signature: sign(
      null,
      Buffer.from(canonicalTokenPayload(payload)),
      keys.privateKey,
    ).toString('base64'),
  };
  return {
    playerId,
    ref: { playerId, displayName },
    wire: encodeTokenForWire(token),
  };
}

const host = identity('Hana');
const guest = identity('Gus');
const stranger = identity('Sam');

let dir: string;
let store: DurableMatchStore;

/** Calls a route the way Next does. */
async function call(
  handler: (req: NextApiRequest, res: NextApiResponse) => Promise<void>,
  method: string,
  wire: string | undefined,
  query: Record<string, string> = {},
): Promise<{ status: number; body: unknown }> {
  const result = { status: 0, body: undefined as unknown };
  const res = {
    setHeader() {},
    status(code: number) {
      result.status = code;
      return this;
    },
    json(body: unknown) {
      result.body = body;
      return this;
    },
  };
  await handler(
    {
      method,
      headers: wire ? { authorization: `Bearer ${wire}` } : {},
      query,
    } as unknown as NextApiRequest,
    res as unknown as NextApiResponse,
  );
  return result;
}

const list = async (wire: string, query: Record<string, string> = {}) =>
  (await call(historyHandler, 'GET', wire, query)).body as IMatchHistory;

const remove = (wire: string, id: string) =>
  call(deleteHandler, 'DELETE', wire, { id });

/** A match between Hana (Alpha) and Gus (Bravo). */
function meta(matchId: string, over: Partial<IMatchMeta> = {}): IMatchMeta {
  const now = new Date().toISOString();
  return {
    matchId,
    hostPlayerId: host.playerId,
    playerIds: [host.playerId, guest.playerId],
    sideAssignments: [
      { playerId: host.playerId, side: 'player' },
      { playerId: guest.playerId, side: 'opponent' },
    ],
    status: 'active',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 4, turnLimit: 5 },
    layout: '1v1',
    seats: occupySeat(
      occupySeat(defaultSeats('1v1'), 'alpha-1', host.ref),
      'bravo-1',
      guest.ref,
    ),
    ...over,
  };
}

function unit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  } as IGameUnit;
}

/** A battle the host really ends by conceding the Alpha side. */
async function fight(
  matchId: string,
  over: Partial<IMatchMeta> = {},
): Promise<void> {
  await store.createMatch(meta(matchId, over));
  const server = ServerMatchHost.create(matchId, store, {
    mapRadius: 4,
    turnLimit: 5,
    random: new SeededRandom(42),
    grid: createMinimalGrid(4),
    playerUnits: [],
    opponentUnits: [],
    gameUnits: [
      unit('alpha-unit', GameSide.Player),
      unit('bravo-unit', GameSide.Opponent),
    ],
    diceSeed: 42,
  });
  await server.whenOpeningSaved();
  await server.handleIntent({
    kind: 'Intent',
    matchId,
    ts: nowIso(),
    playerId: host.playerId,
    intentId: `concede-${matchId}`,
    intent: { kind: 'Concede', side: GameSide.Player },
  } as unknown as IIntent);
  expect((await store.getEvents(matchId)).at(-1)?.type).toBe('game_ended');
  await server.closeMatch();
}

/** A replay file and its index entry, where the server saves them. */
async function saveReplay(matchId: string): Promise<string> {
  const reports = path.join(dir, 'simulation-reports');
  const file = path.join(reports, 'encounter', `${matchId}.jsonl`);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, '{}\n');
  await writeFile(
    path.join(reports, 'replay-index.json'),
    JSON.stringify([{ id: matchId, replaySource: 'encounter' }]),
  );
  return file;
}

/** Every match-store table that holds a row of this match. */
function tablesHolding(matchId: string): string[] {
  const db = store.getDatabase();
  const tables = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'mp\\_%' ESCAPE '\\'",
    )
    .all() as { name: string }[];
  return tables
    .map(({ name }) => name)
    .filter((name) => {
      const columns = db.pragma(`table_info(${name})`) as { name: string }[];
      if (!columns.some((column) => column.name === 'match_id')) return false;
      return !!db
        .prepare(`SELECT 1 FROM ${name} WHERE match_id = ?`)
        .get(matchId);
    })
    .sort();
}

/** The journal events the main database holds for this match. */
const journalRows = (matchId: string): number =>
  (
    getSQLiteService()
      .getDatabase()
      .prepare(
        "SELECT COUNT(*) AS n FROM event_journal_events WHERE stream_type = 'match' AND stream_id = ?",
      )
      .get(matchId) as { n: number }
  ).n;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'match-history-'));
  jest.spyOn(process, 'cwd').mockReturnValue(dir);
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'campaign.db') }).initialize();
  store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
  _setDefaultMatchStoreForTests(store);
});

afterEach(async () => {
  _resetMatchHostRegistry();
  _resetDefaultMatchStore();
  _setCombatJournalAuthorityModeForTests(null);
  if (store.getDatabase().open) store.close();
  resetSQLiteService();
  jest.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});

describe('GET /api/multiplayer/history', () => {
  it('shows each player their own result and a stranger nothing', async () => {
    await fight('battle');
    await saveReplay('battle');
    const ended = (await store.getEvents('battle')).at(-1)!.timestamp;

    const own = await list(host.wire);
    expect(own).toEqual({
      more: false,
      matches: [
        {
          matchId: 'battle',
          endedAt: ended,
          layout: '1v1',
          sides: [['Hana'], ['Gus']],
          result: { kind: 'lost' },
          campaignMission: false,
          replaySaved: true,
          canDelete: true,
        },
      ],
    });
    expect((await list(guest.wire)).matches[0]).toMatchObject({
      result: { kind: 'won' },
      canDelete: false,
    });
    expect(await list(stranger.wire)).toEqual({ matches: [], more: false });
    expect((await call(historyHandler, 'GET', undefined)).status).toBe(401);
  });

  it('gives a host without a side the names of the winners', async () => {
    await fight('judged');
    // Ida and Gus played; Hana only ran the game.
    const ida = identity('Ida');
    store
      .getDatabase()
      .prepare(
        "UPDATE mp_matches SET meta_json = json_set(meta_json, '$.sideAssignments', json(?), '$.seats', json(?))",
      )
      .run(
        JSON.stringify([
          { playerId: ida.playerId, side: 'player' },
          { playerId: guest.playerId, side: 'opponent' },
        ]),
        JSON.stringify(
          occupySeat(
            occupySeat(defaultSeats('1v1'), 'alpha-1', ida.ref),
            'bravo-1',
            guest.ref,
          ),
        ),
      );
    expect((await list(host.wire)).matches[0]).toMatchObject({
      sides: [['Ida'], ['Gus']],
      result: { kind: 'winner', players: ['Gus'] },
    });
  });

  it('leaves out closed lobbies, open matches and campaign sessions', async () => {
    await store.createMatch(meta('never-started', { status: 'lobby' }));
    await store.closeMatch('never-started');
    await store.createMatch(meta('running'));
    await fight('session', {
      coopCampaign: { campaignId: 'c' } as IMatchMeta['coopCampaign'],
    });
    expect(await list(host.wire)).toEqual({ matches: [], more: false });
  });

  it('answers the newest first and says when the limit left some out', async () => {
    await fight('first');
    await new Promise((resolve) => setTimeout(resolve, 5));
    await fight('second');
    const newest = await list(host.wire, { limit: '1' });
    expect(newest.matches.map((match) => match.matchId)).toEqual(['second']);
    expect(newest.more).toBe(true);
    const all = await list(host.wire, { limit: '2' });
    expect(all.matches.map((match) => match.matchId)).toEqual([
      'second',
      'first',
    ]);
    expect(all.more).toBe(false);
    expect(
      (await call(historyHandler, 'GET', host.wire, { limit: '0' })).status,
    ).toBe(400);
  });
});

describe('a second visit to Match History', () => {
  const ids = async (wire: string) =>
    (await list(wire)).matches.map((match) => match.matchId);

  /** How many entries of stored battles one visit checks the signature of. */
  async function entriesChecked(wire: string): Promise<number> {
    const verify = jest.spyOn(crypto, 'verify');
    await list(wire);
    const checks = verify.mock.calls.filter(([, data]) =>
      String(data).startsWith('mekstation-match-entry-v1'),
    );
    verify.mockRestore();
    return checks.length;
  }

  const edit = (sql: string, ...values: unknown[]) =>
    store
      .getDatabase()
      .prepare(sql)
      .run(...values);

  it('does not check an unchanged battle again', async () => {
    await fight('battle');
    const entries = (await store.getEvents('battle')).length;
    expect(await entriesChecked(host.wire)).toBe(entries);
    expect(await entriesChecked(host.wire)).toBe(0);
    expect(await ids(host.wire)).toEqual(['battle']);
  });

  it('gives each player their own view of a remembered battle', async () => {
    await fight('battle');
    await list(host.wire);
    expect(await entriesChecked(guest.wire)).toBe(0);
    expect((await list(guest.wire)).matches[0]).toMatchObject({
      result: { kind: 'won' },
      canDelete: false,
    });
    expect((await list(host.wire)).matches[0]).toMatchObject({
      result: { kind: 'lost' },
      canDelete: true,
    });
    expect(await list(stranger.wire)).toEqual({ matches: [], more: false });
  });

  it('checks again after a new event', async () => {
    await fight('battle');
    await list(host.wire);
    const events = await store.getEvents('battle');
    await store.appendEvent('battle', {
      ...events.at(-1)!,
      id: 'later',
      sequence: events.length,
    });
    expect(await entriesChecked(host.wire)).toBe(events.length + 1);
  });

  it('checks again after a rewind to the same last number', async () => {
    await fight('battle');
    await list(host.wire);
    const events = await store.getEvents('battle');
    const end = events.at(-1)!;
    await store.supersedeFrom('battle', end.sequence, nowIso());
    await store.appendEvent('battle', {
      ...end,
      payload: { ...end.payload, winner: GameSide.Player },
    } as typeof end);
    expect(await store.getEvents('battle')).toHaveLength(events.length);
    expect(await entriesChecked(host.wire)).toBe(events.length);
    expect((await list(host.wire)).matches[0]?.result).toEqual({ kind: 'won' });
  });

  it.each([
    [
      'an earlier event',
      "UPDATE mp_match_events SET event_json = json_set(event_json, '$.turn', 99) WHERE sequence = 1",
    ],
    [
      'an earlier state digest',
      "UPDATE mp_match_events SET state_digest = 'other' WHERE sequence = 1",
    ],
    [
      'an earlier signature',
      "UPDATE mp_match_events SET signature = 'other' WHERE sequence = 1",
    ],
    [
      'the names in the first entry',
      "UPDATE mp_match_records SET header_json = json_set(header_json, '$.gmPlayerId', 'other')",
    ],
    [
      'the length of the record',
      'UPDATE mp_match_records SET last_sequence = last_sequence + 1',
    ],
  ])('notices a change of %s after a good check', async (_what, sql) => {
    jest.spyOn(logger, 'error').mockImplementation(() => {});
    await fight('battle');
    expect(await ids(host.wire)).toEqual(['battle']);
    edit(sql);
    expect(await ids(host.wire)).toEqual([]);
  });

  it('never remembers a failed check', async () => {
    const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
    await fight('battle');
    const { signature } = store
      .getDatabase()
      .prepare('SELECT signature FROM mp_match_events WHERE sequence = 1')
      .get() as { signature: string };
    edit("UPDATE mp_match_events SET signature = 'x' WHERE sequence = 1");
    errors.mockClear();
    expect(await ids(host.wire)).toEqual([]);
    expect(await entriesChecked(host.wire)).toBeGreaterThan(0);
    expect(errors).toHaveBeenCalledTimes(2);
    edit(
      'UPDATE mp_match_events SET signature = ? WHERE sequence = 1',
      signature,
    );
    expect(await ids(host.wire)).toEqual(['battle']);
  });

  it('checks every signature of a new battle on the thread pool', async () => {
    await fight('battle');
    const entries = (await store.getEvents('battle')).length;
    const verify = jest.spyOn(crypto, 'verify');
    expect(await ids(host.wire)).toEqual(['battle']);
    const inPool = verify.mock.calls
      .filter(([, data]) =>
        String(data).startsWith('mekstation-match-entry-v1'),
      )
      .map((args: unknown[]) => typeof args[4] === 'function');
    expect(inPool).toEqual(Array.from({ length: entries }, () => true));
  });

  it('checks a battle once for two visitors at the same time', async () => {
    await fight('battle');
    const entries = (await store.getEvents('battle')).length;
    const verify = jest.spyOn(crypto, 'verify');
    const seen = await Promise.all([ids(host.wire), ids(guest.wire)]);
    expect(seen).toEqual([['battle'], ['battle']]);
    const checks = verify.mock.calls.filter(([, data]) =>
      String(data).startsWith('mekstation-match-entry-v1'),
    );
    expect(checks).toHaveLength(entries);
  });

  const otherKey = generateKeyPairSync('ed25519')
    .publicKey.export({ format: 'der', type: 'spki' })
    .toString('base64');
  const copyRow = (sequence: string) =>
    `INSERT INTO mp_match_events
       (match_id, sequence, event_json, digest, state_digest, signer, signature)
     SELECT match_id, ${sequence}, json_set(event_json, '$.sequence', ${sequence}),
            digest, state_digest, signer, signature
       FROM mp_match_events ORDER BY sequence DESC LIMIT 1`;
  const set = (column: string, value: string, where = 'sequence = 1') =>
    `UPDATE mp_match_events SET ${column} = ${value} WHERE ${where}`;

  it.each([
    [
      'a changed event',
      [set('event_json', "json_set(event_json, '$.turn', 9)")],
    ],
    [
      'a changed ending',
      [
        set(
          'event_json',
          "json_set(event_json, '$.payload.winner', 'player')",
          "event_json LIKE '%game_ended%'",
        ),
      ],
    ],
    ['a missing event', ['DELETE FROM mp_match_events WHERE sequence = 1']],
    [
      'a missing first event',
      ['DELETE FROM mp_match_events WHERE sequence = 0'],
    ],
    ['an extra event', [copyRow('sequence + 1')]],
    [
      'swapped events',
      [
        set('sequence', '-1'),
        set('sequence', '1', 'sequence = 2'),
        set('sequence', '2', 'sequence = -1'),
      ],
    ],
    ['another digest', [set('digest', "'other'")]],
    ['no digest', [set('digest', 'NULL')]],
    ['another state digest', [set('state_digest', "'other'")]],
    ['no state digest', [set('state_digest', 'NULL')]],
    [
      'another signature',
      [
        set(
          'signature',
          '(SELECT signature FROM mp_match_events WHERE sequence = 0)',
        ),
      ],
    ],
    ['no signature', [set('signature', 'NULL')]],
    ['a signature that is not one', [set('signature', "'x'")]],
    ['another key', [set('signer', `'${otherKey}'`)]],
    ['no key', [set('signer', 'NULL')]],
    ['a key that is not one', [set('signer', "'x'")]],
    [
      'other names',
      [
        "UPDATE mp_match_records SET header_json = json_set(header_json, '$.gmPlayerId', 'x')",
      ],
    ],
    [
      'a longer record',
      ['UPDATE mp_match_records SET last_sequence = last_sequence + 1'],
    ],
    [
      'a shorter record',
      ['UPDATE mp_match_records SET last_sequence = last_sequence - 1'],
    ],
  ])('shows no battle with %s on the first visit', async (_what, edits) => {
    const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
    await fight('battle');
    for (const sql of edits) edit(sql);
    const damage = store.checkMatchRecord('battle');
    if (damage.kind !== 'broken') throw new Error('The edit did no damage');
    expect(await ids(host.wire)).toEqual([]);
    expect(errors.mock.calls).toEqual([
      [
        `[matchCompletion] the record of match battle is damaged: ${damage.message}`,
      ],
    ]);
  });

  it.each([
    ['damaged', set('event_json', "json_set(event_json, '$.turn', 9)")],
    ['made longer', copyRow('sequence + 1')],
    ['deleted', 'DELETE FROM mp_matches'],
  ])('leaves out a battle %s during its check', async (_what, sql) => {
    jest.spyOn(logger, 'error').mockImplementation(() => {});
    await fight('battle');
    const ahead = store.checkMatchRecordAhead;
    store.checkMatchRecordAhead = (matchId) => {
      const checked = ahead(matchId);
      edit(sql);
      return checked;
    };
    expect(await ids(host.wire)).toEqual([]);
    store.checkMatchRecordAhead = ahead;
    expect(await ids(host.wire)).toEqual([]);
  });

  it('shows the new ending of a battle rewound during its check', async () => {
    await fight('battle');
    const end = (await store.getEvents('battle')).at(-1)!;
    const ahead = store.checkMatchRecordAhead;
    store.checkMatchRecordAhead = async (matchId) => {
      const checked = ahead(matchId);
      await store.supersedeFrom('battle', end.sequence, nowIso());
      await store.appendEvent('battle', {
        ...end,
        payload: { ...end.payload, winner: GameSide.Player },
      } as typeof end);
      return checked;
    };
    expect((await list(host.wire)).matches[0]?.result).toEqual({ kind: 'won' });
  });

  it('lets other work run between battles and leaves out one deleted meanwhile', async () => {
    await fight('older');
    await new Promise((resolve) => setTimeout(resolve, 5));
    await fight('newer');
    const check = store.recheckMatchRecord;
    const checked: string[] = [];
    store.recheckMatchRecord = (matchId) => {
      checked.push(matchId);
      if (matchId === 'newer')
        setTimeout(() => store.deleteFinishedMatch('older'), 0);
      return check(matchId);
    };
    expect(await ids(host.wire)).toEqual(['newer']);
    expect(checked).toEqual(['newer', 'older']);
  });
});

describe('the match details route', () => {
  it('still answers the players and not a stranger', async () => {
    await fight('battle');
    const get = (wire: string) =>
      call(matchHandler, 'GET', wire, { id: 'battle' });
    expect((await get(guest.wire)).status).toBe(200);
    expect((await get(stranger.wire)).status).toBe(404);
  });
});

describe('DELETE /api/multiplayer/history/:id', () => {
  it('answers a guest and a stranger like an unknown match', async () => {
    await fight('battle');
    for (const wire of [guest.wire, stranger.wire]) {
      const refused = await remove(wire, 'battle');
      const unknown = await remove(wire, 'no-such');
      expect(refused.status).toBe(404);
      expect(refused.body).toEqual({
        error: (unknown.body as { error: string }).error.replace(
          'no-such',
          'battle',
        ),
      });
    }
    expect((await list(host.wire)).matches).toHaveLength(1);
  });

  it('removes every row and the replay, and the next start is clean', async () => {
    // Mirrored to the event journal, so there is something there to keep.
    _setCombatJournalAuthorityModeForTests('enabled');
    await fight('battle');
    await fight('kept');
    const file = await saveReplay('battle');
    const before = tablesHolding('battle');
    expect(before).toEqual(
      expect.arrayContaining([
        'mp_command_receipts',
        'mp_match_events',
        'mp_match_outbox',
        'mp_match_records',
        'mp_matches',
      ]),
    );
    const journal = journalRows('battle');
    expect(journal).toBeGreaterThan(0);

    expect(await remove(host.wire, 'battle')).toEqual({
      status: 200,
      body: { ok: true },
    });

    expect(tablesHolding('battle')).toEqual([]);
    expect(tablesHolding('kept')).toContain('mp_matches');
    expect(existsSync(file)).toBe(false);
    expect(
      JSON.parse(
        await readFile(
          path.join(dir, 'simulation-reports', 'replay-index.json'),
          'utf8',
        ),
      ),
    ).toEqual([]);
    // The journal is append-only: its rows stay.
    expect(journalRows('battle')).toBe(journal);
    expect((await remove(host.wire, 'battle')).status).toBe(404);

    _resetMatchHostRegistry();
    store.close();
    store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
    _setDefaultMatchStoreForTests(store);
    const errors = jest.spyOn(logger, 'error');
    const warnings = jest.spyOn(logger, 'warn');
    await expect(bootstrapMultiplayerServer()).resolves.toMatchObject({
      recovered: 0,
      failed: 0,
    });
    expect(errors).not.toHaveBeenCalled();
    // The units here are invented, so the kept match has no Battle Value.
    expect(warnings.mock.calls.map(([text]) => text)).toEqual([
      '[match-replay] no Battle Value for match kept',
    ]);
    expect((await list(host.wire)).matches.map((m) => m.matchId)).toEqual([
      'kept',
    ]);
  });

  it('cascades from the match in every table that names one', () => {
    const db = store.getDatabase();
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'mp\\_%' ESCAPE '\\' AND name <> 'mp_matches'",
      )
      .all() as { name: string }[];
    const loose = tables.filter(({ name }) => {
      const columns = db.pragma(`table_info(${name})`) as { name: string }[];
      if (!columns.some((column) => column.name === 'match_id')) return false;
      const keys = db.pragma(`foreign_key_list(${name})`) as {
        table: string;
        on_delete: string;
      }[];
      return !keys.some(
        (key) =>
          key.on_delete === 'CASCADE' &&
          (key.table === 'mp_matches' || key.table === 'mp_match_events'),
      );
    });
    expect(loose).toEqual([]);
  });

  it.each<[string, Partial<IMatchMeta>, RegExp]>([
    ['an open match', {}, /not finished/],
    [
      'a co-op campaign session',
      { coopCampaign: { campaignId: 'c' } as IMatchMeta['coopCampaign'] },
      /campaign session/,
    ],
  ])('keeps %s', async (_name, over, reason) => {
    await store.createMatch(meta('kept', over));
    const refused = await remove(host.wire, 'kept');
    expect(refused.status).toBe(409);
    expect((refused.body as { error: string }).error).toMatch(reason);
    expect(tablesHolding('kept')).toContain('mp_matches');
  });

  it('keeps a finished campaign mission, which is listed', async () => {
    await fight('mission');
    const db = store.getDatabase();
    db.prepare(
      "UPDATE mp_matches SET meta_json = json_set(meta_json, '$.coopMission', json(?))",
    ).run(JSON.stringify({ campaignId: 'c' }));
    expect((await list(host.wire)).matches[0]).toMatchObject({
      campaignMission: true,
      canDelete: false,
    });
    const refused = await remove(host.wire, 'mission');
    expect(refused.status).toBe(409);
    expect((refused.body as { error: string }).error).toMatch(/corrections/);
    expect(tablesHolding('mission')).toContain('mp_match_events');
  });

  it('deletes nothing from the store for a match that is not closed', async () => {
    await store.createMatch(meta('open'));
    expect(store.deleteFinishedMatch('open')).toBe(false);
    expect(store.deleteFinishedMatch('no-such')).toBe(false);
    expect(store.size()).toBe(1);
  });
});
