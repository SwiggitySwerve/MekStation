/**
 * The signed record of a hosted match, over a battle played through the real
 * host into a real database file. Each case gets its own copy of that file.
 */

import Database from 'better-sqlite3';
import { createPrivateKey, sign } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { ReplayQuarantineRegistry } from '@/lib/events/replay/ReplayQuarantineRegistry';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GamePhase } from '@/types/gameplay';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { logger } from '@/utils/logger';

import type { ServerMatchHost } from '../ServerMatchHost';

import {
  DurableMatchStore,
  _setFailAtHeadUpdateForTests,
} from '../DurableMatchStore';
import { readEffectiveCommittedEvents } from '../matchCompletion';
import {
  matchEntrySigningBytes,
  matchRecordHeaderDigest,
} from '../matchRecord';
import { recoverActiveMatches } from '../MatchRecovery';
import { createHostedTurnDriver } from './hostedRecoveryTurn.test-helpers';
import {
  startRewindableDuel,
  WARM_RECONNECT_GM as GM,
  WARM_RECONNECT_GUEST as GUEST,
  WARM_RECONNECT_MATCH_ID as MATCH,
  warmReconnectMeta,
} from './warmReconnectMatch.test-helpers';

interface IProofRow {
  readonly sequence: number;
  readonly event_json: string;
  readonly digest: string | null;
  readonly state_digest: string | null;
  readonly signer: string | null;
  readonly signature: string | null;
}

/** The event journal that belongs to a match file, as a device holds both. */
const journalOf = (file: string): string => `${file}.journal`;

function useJournal(file: string): void {
  resetSQLiteService();
  getSQLiteService({ path: journalOf(file) }).initialize();
}

/** The file as the version before signed records left it. */
function asOlderVersion(file: string): void {
  const older = new Database(file);
  older.exec(`
    DROP TABLE mp_match_records;
    DROP TABLE mp_device_signing_key;
    ${['mp_match_events', 'mp_match_events_superseded']
      .flatMap((table) =>
        ['digest', 'state_digest', 'signer', 'signature'].map(
          (column) => `ALTER TABLE ${table} DROP COLUMN ${column};`,
        ),
      )
      .join('\n')}
    PRAGMA user_version = 1;
  `);
  older.close();
}

/** What a replay shows: the state after each event, first to last. */
function replayStates(events: readonly IGameEvent[]) {
  return events.map(
    (_, index) =>
      hydrateGameSessionFromEvents(MATCH, events.slice(0, index + 1))
        .currentState,
  );
}

describe('the signed record of a hosted match', () => {
  let root: string;
  let played: string;
  /** The same opening, played by a host that keeps no journal. */
  let playedUnjournaled: string;
  let playedErrors: unknown[][];
  let store: DurableMatchStore;
  const hosts: ServerMatchHost[] = [];

  const rows = (): IProofRow[] =>
    store
      .getDatabase()
      .prepare(
        'SELECT * FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
      )
      .all(MATCH) as IProofRow[];
  const edit = (sql: string, ...values: unknown[]) =>
    store
      .getDatabase()
      .prepare(sql)
      .run(...values);
  const restart = async () => {
    const quarantine = new ReplayQuarantineRegistry();
    const result = await recoverActiveMatches(store, quarantine);
    hosts.push(...Array.from(result.hosts.values()));
    return { ...result, quarantine };
  };
  const playOn = (host: ServerMatchHost, tag: string) =>
    createHostedTurnDriver(MATCH).step(host, tag);

  beforeAll(async () => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'match-record-'));
    played = path.join(root, 'played.db');
    const errors = jest.spyOn(logger, 'error').mockImplementation(() => {});
    playedUnjournaled = path.join(root, 'unjournaled.db');
    _setCombatJournalAuthorityModeForTests('off');
    const older = new DurableMatchStore({ path: playedUnjournaled });
    await startRewindableDuel(older, false);
    older.close();
    _setCombatJournalAuthorityModeForTests(null);
    errors.mockClear();
    useJournal(played);
    const first = new DurableMatchStore({ path: played });
    await startRewindableDuel(first, true);
    playedErrors = errors.mock.calls;
    first.close();
    resetSQLiteService();
  });

  beforeEach(() => {
    const file = path.join(fs.mkdtempSync(path.join(root, 'case-')), 'm.db');
    fs.copyFileSync(played, file);
    fs.copyFileSync(journalOf(played), journalOf(file));
    useJournal(file);
    store = new DurableMatchStore({ path: file });
    jest.spyOn(logger, 'error').mockImplementation(() => {});
    jest.spyOn(logger, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    _setFailAtHeadUpdateForTests(false);
    _setCombatJournalAuthorityModeForTests(null);
    jest.restoreAllMocks();
    store.close();
    resetSQLiteService();
  });

  afterAll(() => fs.rmSync(root, { recursive: true, force: true }));

  it('names the build and the players first and proves every entry', () => {
    const check = store.checkMatchRecord(MATCH);

    expect(check).toMatchObject({
      kind: 'intact',
      stateDiffersAt: null,
      header: {
        matchId: MATCH,
        gmPlayerId: GM,
        players: [
          { playerId: GM, displayName: 'Host', side: 'player' },
          { playerId: GUEST, displayName: 'Guest', side: 'opponent' },
        ],
      },
    });
    expect(rows().length).toBeGreaterThan(5);
    for (const row of rows()) {
      expect(row.digest).toMatch(/^[0-9a-f]{64}$/);
      expect(row.state_digest).toMatch(/^[0-9a-f]{64}$/);
      expect(row.signature).not.toBeNull();
    }
    // The live game compared itself with the record after each order.
    expect(playedErrors).toEqual([]);
  });

  it('continues the same record after a restart', async () => {
    const before = rows();
    const { hosts: recovered } = await restart();
    await playOn(recovered.get(MATCH)!, 'after');

    expect(rows().length).toBeGreaterThan(before.length);
    expect(rows().slice(0, before.length)).toEqual(before);
    expect(store.checkMatchRecord(MATCH)).toMatchObject({
      kind: 'intact',
      stateDiffersAt: null,
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('reports a running game that no longer matches its record', async () => {
    const host = (await restart()).hosts.get(MATCH)!;
    jest.spyOn(store, 'readMatchRecordState').mockImplementation(() => ({
      sequence: rows().length - 1,
      stateDigest: 'another state',
    }));
    await playOn(host, 'after');

    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining(
        `differs from its record after entry ${rows().length - 1}`,
      ),
    );
  });

  const reopen = (file: string) => {
    store.close();
    useJournal(file);
    store = new DurableMatchStore({ path: file });
  };
  const concede = (host: ServerMatchHost) =>
    createHostedTurnDriver(MATCH).submit(host, {
      intentId: 'the-end',
      playerId: GUEST,
      intent: { kind: 'Concede', side: 'opponent' },
    });

  const swap = (left: number, right: number) => {
    const [a, b] = [rows()[left].event_json, rows()[right].event_json];
    const put = 'UPDATE mp_match_events SET event_json = ? WHERE sequence = ?';
    edit(put, b, left);
    edit(put, a, right);
  };
  it.each<[string, () => unknown, string, number, string]>([
    [
      'a changed entry',
      () =>
        edit(
          `UPDATE mp_match_events
              SET event_json = json_set(event_json, '$.turn', 9)
            WHERE sequence = 3`,
        ),
      'changed',
      3,
      'broken-lineage',
    ],
    [
      'a missing entry',
      () => edit('DELETE FROM mp_match_events WHERE sequence = 2'),
      'missing',
      2,
      'sequence-gap',
    ],
    [
      'entries missing at the end',
      () => edit('DELETE FROM mp_match_events WHERE sequence >= 4'),
      'missing',
      4,
      'sequence-gap',
    ],
    [
      'a changed state digest',
      () =>
        edit(
          `UPDATE mp_match_events SET state_digest = 'another state'
            WHERE sequence = 3`,
        ),
      'signature',
      3,
      'broken-lineage',
    ],
    [
      'a missing signature',
      () =>
        edit('UPDATE mp_match_events SET signature = NULL WHERE sequence = 3'),
      'signature',
      3,
      'broken-lineage',
    ],
    ['swapped entries', () => swap(2, 4), 'moved', 2, 'broken-lineage'],
    [
      'an added entry',
      () =>
        edit(
          `INSERT INTO mp_match_events (match_id, sequence, event_json)
           SELECT match_id, sequence + 1,
                  json_set(event_json, '$.sequence', sequence + 1)
             FROM mp_match_events ORDER BY sequence DESC LIMIT 1`,
        ),
      'changed',
      -1,
      'broken-lineage',
    ],
    [
      'another GM in the first entry',
      () =>
        edit(
          `UPDATE mp_match_records
              SET header_json = json_set(header_json, '$.gmPlayerId', 'x')`,
        ),
      'signature',
      0,
      'broken-lineage',
    ],
  ])(
    'names %s and refuses only that match',
    async (_name, damage, problem, at, reason) => {
      const sequence = at < 0 ? rows().length : at;
      damage();

      const check = store.checkMatchRecord(MATCH);
      expect(check).toMatchObject({ kind: 'broken', problem, sequence });

      const { hosts: recovered, blocked, quarantine } = await restart();
      expect(recovered.size).toBe(0);
      expect(blocked).toEqual([
        {
          matchId: MATCH,
          reason,
          evidence: [expect.stringContaining(`Entry ${sequence} `)],
        },
      ]);
      expect(
        quarantine.isQuarantined({
          authorityType: 'match',
          authorityId: MATCH,
        }),
      ).toBe(true);
    },
  );

  it('goes on when this build reaches another state, and says from where', async () => {
    const key = store
      .getDatabase()
      .prepare('SELECT private_key FROM mp_device_signing_key')
      .pluck()
      .get() as string;
    const check = store.checkMatchRecord(MATCH);
    if (check.kind !== 'intact') throw new Error('record is not intact');
    for (const row of rows().slice(5)) {
      const entry = {
        headerDigest: matchRecordHeaderDigest(check.header),
        sequence: row.sequence,
        digest: row.digest!,
        stateDigest: 'the state of another build',
      };
      edit(
        `UPDATE mp_match_events SET state_digest = ?, signature = ?
          WHERE sequence = ?`,
        entry.stateDigest,
        sign(
          null,
          matchEntrySigningBytes(entry),
          createPrivateKey(key),
        ).toString('base64'),
        row.sequence,
      );
    }

    expect(store.checkMatchRecord(MATCH)).toMatchObject({
      kind: 'intact',
      stateDiffersAt: 5,
    });
    const { hosts: recovered } = await restart();
    expect(recovered.has(MATCH)).toBe(true);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.stringContaining('another state in this build after entry 5'),
    );
  });

  // The journaled host answers a failed write and stays open; the older
  // host, without a journal, closes the match.
  it.each<[string, 'enabled' | 'off', number]>([
    ['a journaled battle', 'enabled', 1],
    ['a battle without a journal', 'off', 0],
  ])(
    'leaves no half entry when the write is cut off, %s',
    async (_host, mode, stillOpen) => {
      _setCombatJournalAuthorityModeForTests(mode);
      if (mode === 'off') {
        // A match file alone, as a battle begun before the journal has.
        store.close();
        resetSQLiteService();
        store = new DurableMatchStore({ path: playedUnjournaled });
      }
      const host = (await restart()).hosts.get(MATCH)!;
      const before = rows();
      _setFailAtHeadUpdateForTests(true);
      await expect(playOn(host, 'cut')).rejects.toThrow();
      _setFailAtHeadUpdateForTests(false);

      expect(rows()).toEqual(before);
      expect(store.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
      const again = (await restart()).hosts;
      // Either way the record is whole.
      expect(again.size).toBe(stillOpen);
    },
  );

  it('plays a running match of an older version on and never signs it', async () => {
    const file = path.join(root, 'older.db');
    fs.copyFileSync(played, file);
    asOlderVersion(file);
    reopen(file);
    const stored = rows().map((row) => row.event_json);

    const { hosts: recovered } = await restart();
    await playOn(recovered.get(MATCH)!, 'after');

    expect(store.checkMatchRecord(MATCH)).toEqual({ kind: 'unsigned' });
    expect(rows().length).toBeGreaterThan(stored.length);
    expect(
      rows()
        .slice(0, stored.length)
        .map((row) => row.event_json),
    ).toEqual(stored);
    expect(rows().every((row) => row.digest === null)).toBe(true);
  });

  it('leaves the old or the new record when the computer stops during a write', async () => {
    const file = store.getDatabase().name;
    const cuts: string[] = [];
    // What a power cut leaves: the files on disk as each proof is written.
    store.getDatabase().function('cut_power', () => {
      const cut = path.join(root, `cut-${cuts.length}.db`);
      for (const [from, to] of [
        [file, cut],
        [journalOf(file), journalOf(cut)],
      ])
        for (const suffix of ['', '-wal'])
          fs.copyFileSync(from + suffix, to + suffix);
      cuts.push(cut);
      return null;
    });
    store.getDatabase().exec(
      `CREATE TEMP TRIGGER power AFTER UPDATE OF signature ON mp_match_events
        BEGIN SELECT cut_power(); END`,
    );
    const host = (await restart()).hosts.get(MATCH)!;
    const before = rows();
    await playOn(host, 'cut');
    const after = rows();

    expect(cuts.length).toBeGreaterThan(0);
    for (const cut of cuts) {
      reopen(cut);
      expect([before, after]).toContainEqual(rows());
      expect(store.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
    }
    // The last cut opens and plays on, with one unbroken record.
    await playOn((await restart()).hosts.get(MATCH)!, 'again');
    expect(rows().length).toBeGreaterThan(before.length);
    expect(store.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
  });

  it('shows a finished battle the same with a record, without one and from an older version', async () => {
    await concede((await restart()).hosts.get(MATCH)!);
    const file = store.getDatabase().name;
    const events = await store.getEvents(MATCH);
    const shown = replayStates(events);
    const bytes = rows().map((row) => row.event_json);
    expect((await store.getMatchMeta(MATCH)).status).toBe('completed');
    expect(hasCommittedGameEnded(events)).toBe(true);
    expect(store.checkMatchRecord(MATCH)).toMatchObject({
      kind: 'intact',
      stateDiffersAt: null,
    });
    expect(await readEffectiveCommittedEvents(store, MATCH)).toEqual(events);

    store.close();
    asOlderVersion(file);
    store = new DurableMatchStore({ path: file });
    await restart();

    expect(store.checkMatchRecord(MATCH)).toEqual({ kind: 'unsigned' });
    expect(rows().map((row) => row.event_json)).toEqual(bytes);
    const old = await readEffectiveCommittedEvents(store, MATCH);
    expect(old).toEqual(events);
    expect(replayStates(old!)).toEqual(shown);
  });

  it('takes no result from a finished battle whose record is damaged', async () => {
    await concede((await restart()).hosts.get(MATCH)!);
    edit('DELETE FROM mp_match_events WHERE sequence = 2');

    expect(await readEffectiveCommittedEvents(store, MATCH)).toBeNull();
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('Entry 2 is missing'),
    );
  });

  it('gives the part before the first damaged entry, and none without damage', async () => {
    expect(store.intactMatchPart(MATCH)).toBeNull();
    const events = await store.getEvents(MATCH);
    edit(
      `UPDATE mp_match_events SET event_json = json_set(event_json, '$.turn', 99)
        WHERE sequence = 3`,
    );
    expect(store.intactMatchPart(MATCH)).toMatchObject({
      sequence: 3,
      message: 'Entry 3 was changed after it was written.',
      events: events.slice(0, 3),
      header: { matchId: MATCH },
    });
  });

  it('starts the record when the lobby closes, with the players it then has', async () => {
    const lobby = 'lobby-match';
    const opening = (await store.getEvents(MATCH)).slice(0, 2);
    const seats = defaultSeats('1v1');
    await store.createMatch({
      ...warmReconnectMeta,
      matchId: lobby,
      status: 'lobby',
      roomCode: 'ABC234',
      sideAssignments: [{ playerId: GM, side: 'player' }],
      seats,
    });
    for (const event of opening)
      await store.appendEvent(lobby, { ...event, gameId: lobby } as IGameEvent);
    expect(store.checkMatchRecord(lobby)).toEqual({ kind: 'unsigned' });

    await store.updateMatchMeta(lobby, {
      status: 'active',
      sideAssignments: warmReconnectMeta.sideAssignments,
      seats: warmReconnectMeta.seats,
    });

    const check = store.checkMatchRecord(lobby);
    expect(check).toMatchObject({ kind: 'intact', stateDiffersAt: null });
    expect(
      check.kind === 'intact' && check.header.players.map((p) => p.playerId),
    ).toEqual([GM, GUEST]);
    expect(store.readMatchRecordState(lobby)?.sequence).toBe(1);

    // The header is the match history: a seat given to AI later stays in it.
    await store.updateMatchMeta(lobby, {
      sideAssignments: [{ playerId: GM, side: 'player' }],
      seats,
    });
    const later = store.checkMatchRecord(lobby);
    expect(
      later.kind === 'intact' && later.header.players.map((p) => p.playerId),
    ).toEqual([GM, GUEST]);
  });

  it('continues from the cut after a rewind and keeps the proof of what it cut', async () => {
    const events = await store.getEvents(MATCH);
    const cut = events.length - 2;
    const proofs = rows().slice(cut);
    await store.supersedeFrom(MATCH, cut, '2026-12-23T00:00:00.000Z');
    expect(store.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });

    await store.appendEvent(MATCH, {
      ...events[cut],
      timestamp: '2026-12-23T00:00:01.000Z',
    });

    expect(store.checkMatchRecord(MATCH)).toMatchObject({
      kind: 'intact',
      stateDiffersAt: null,
    });
    expect(
      store
        .getDatabase()
        .prepare(
          `SELECT sequence, event_json, digest, state_digest, signer, signature
             FROM mp_match_events_superseded ORDER BY sequence`,
        )
        .all(),
    ).toEqual(
      proofs.map(({ sequence, ...row }) => ({
        sequence,
        event_json: row.event_json,
        digest: row.digest,
        state_digest: row.state_digest,
        signer: row.signer,
        signature: row.signature,
      })),
    );
  });

  it('goes on under another key after an import on another computer', async () => {
    edit('DELETE FROM mp_device_signing_key');
    const file = store.getDatabase().name;
    store.close();
    store = new DurableMatchStore({ path: file });
    const { hosts: recovered } = await restart();
    await playOn(recovered.get(MATCH)!, 'elsewhere');

    expect(new Set(rows().map((row) => row.signer)).size).toBe(2);
    expect(store.checkMatchRecord(MATCH)).toMatchObject({ kind: 'intact' });
  });
});
