/**
 * Request fingerprints and superseded command identity, run against BOTH
 * match stores.
 *
 * The split-storage fault: a command committed, its reply
 * was lost, a GM rewind archived its receipt, and the retry of the SAME
 * command id then wrote a fresh batch onto the replacement branch while
 * the journal mirror refused it as a duplicate (store 3 / journal 2).
 * The store-side defence is that an archived external command id can
 * never commit again, and that the refusal happens before any write.
 *
 * Generated ids without a request fingerprint keep their old behaviour so
 * nothing that legitimately re-mints an id after a rewind starts failing.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchCommandBatch } from '@/lib/multiplayer/server/matchCommandBatchTypes';

import { MatchNotFoundError } from '@/lib/multiplayer/server/IMatchStore';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import { DurableMatchStore } from '../DurableMatchStore';
import {
  migrateMatchStoreSupersession,
  RECEIPTS_SUPERSEDED_TABLE,
} from '../DurableMatchStore.supersede';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { matchCommandFingerprint } from '../matchCommandBatch';

const AT = '2026-12-18T12:00:00.000Z';
const MATCH_ID = 'superseded-command-1';
const CUT = 2;

function meta(): IMatchMeta {
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5 },
  };
}

function event(sequence: number, id = `evt-${sequence}`): IGameEvent {
  return {
    id,
    gameId: MATCH_ID,
    sequence,
    type: GameEventType.PhaseChanged,
    timestamp: AT,
    turn: 1,
    phase: GamePhase.Movement,
    payload: { fromPhase: GamePhase.Initiative, toPhase: GamePhase.Movement },
  } as unknown as IGameEvent;
}

const PREFIX: IMatchCommandBatch = {
  commandId: 'cmd-prefix',
  actorId: 'p1',
  expectedRevision: 0,
  events: [event(0), event(1)],
};

/** The order the guest sent before the rewind; its reply was lost. */
const ADVANCE: IMatchCommandBatch = {
  commandId: 'intent-advance',
  actorId: 'p2',
  expectedRevision: CUT,
  events: [event(2), event(3)],
  intentFingerprint: 'intent:v1:advance-phase',
};

/** The same id offered again on the replacement branch. */
const ADVANCE_RETRY_ON_REPLACEMENT: IMatchCommandBatch = {
  ...ADVANCE,
  events: [event(2, 'evt-2-replacement-roll')],
};

type Store = DurableMatchStore | InMemoryMatchStore;

describe.each([
  ['InMemoryMatchStore', (): Store => new InMemoryMatchStore({ quiet: true })],
  [
    'DurableMatchStore',
    (): Store => new DurableMatchStore({ path: ':memory:' }),
  ],
] as const)('%s request fingerprint and superseded ids', (_name, build) => {
  let store: Store;

  beforeEach(async () => {
    store = build();
    await store.createMatch(meta());
    expect((await store.appendCommandBatch(MATCH_ID, PREFIX)).kind).toBe(
      'committed',
    );
  });

  afterEach(() => {
    if (store instanceof DurableMatchStore) store.close();
  });

  async function liveSequences(): Promise<number[]> {
    return (await store.getEvents(MATCH_ID)).map((row) => row.sequence);
  }

  it('reads only the receipt range even after later commands', async () => {
    await store.appendCommandBatch(MATCH_ID, ADVANCE);
    expect(await store.getEvents(MATCH_ID, 0, 1)).toEqual(PREFIX.events);
    expect(await store.getEvents(MATCH_ID, 1, 2)).toEqual([event(1), event(2)]);
    expect(await store.getEvents(MATCH_ID, 2, 1)).toEqual([]);
  });

  it('persists the request fingerprint on the committed receipt', async () => {
    const result = await store.appendCommandBatch(MATCH_ID, ADVANCE);
    expect(result.kind).toBe('committed');
    if (result.kind !== 'committed') return;
    expect(result.receipt.intentFingerprint).toBe('intent:v1:advance-phase');
    expect(
      (await store.getCommandReceipt(MATCH_ID, ADVANCE.commandId))
        ?.intentFingerprint,
    ).toBe('intent:v1:advance-phase');
  });

  it('keeps the legacy receipt shape when no fingerprint was offered', async () => {
    const receipt = await store.getCommandReceipt(MATCH_ID, PREFIX.commandId);
    expect(receipt).not.toBeNull();
    expect(Object.keys(receipt!)).not.toContain('intentFingerprint');
    expect(Object.keys(receipt!)).not.toContain('servedBranchId');
  });

  it('keeps the serving branch on the receipt and refuses to claim it on another branch', async () => {
    const batch = { ...ADVANCE, servedBranchId: 'branch-1' };
    const result = await store.appendCommandBatch(MATCH_ID, batch);
    expect(result).toMatchObject({
      kind: 'committed',
      receipt: { servedBranchId: 'branch-1' },
    });
    expect(
      await store.getCommandReceipt(MATCH_ID, ADVANCE.commandId),
    ).toMatchObject({ servedBranchId: 'branch-1' });
    expect(
      await store.appendCommandBatch(MATCH_ID, {
        ...batch,
        servedBranchId: 'branch-2',
      }),
    ).toMatchObject({ kind: 'integrity-conflict' });
    expect(await liveSequences()).toEqual([0, 1, 2, 3]);
  });

  it('answers an exact retry as a duplicate and writes nothing', async () => {
    await store.appendCommandBatch(MATCH_ID, ADVANCE);
    const retry = await store.appendCommandBatch(MATCH_ID, ADVANCE);
    expect(retry.kind).toBe('duplicate-command');
    expect(await liveSequences()).toEqual([0, 1, 2, 3]);
  });

  it('refuses the same id carrying a different request fingerprint', async () => {
    await store.appendCommandBatch(MATCH_ID, ADVANCE);
    const reused = await store.appendCommandBatch(MATCH_ID, {
      ...ADVANCE,
      intentFingerprint: 'intent:v1:concede',
    });
    expect(reused).toEqual({
      kind: 'integrity-conflict',
      commandId: ADVANCE.commandId,
    });
    expect(await liveSequences()).toEqual([0, 1, 2, 3]);
  });

  it('accepts a fingerprinted retry of a receipt written without one', async () => {
    await store.appendCommandBatch(MATCH_ID, {
      ...ADVANCE,
      intentFingerprint: undefined,
    });
    const retry = await store.appendCommandBatch(MATCH_ID, ADVANCE);
    expect(retry.kind).toBe('duplicate-command');
  });

  it('reports only archived command ids as superseded', async () => {
    await store.appendCommandBatch(MATCH_ID, ADVANCE);
    expect(await store.hasSupersededCommand(MATCH_ID, ADVANCE.commandId)).toBe(
      false,
    );
    await store.supersedeFrom(MATCH_ID, CUT, AT);
    expect(await store.hasSupersededCommand(MATCH_ID, ADVANCE.commandId)).toBe(
      true,
    );
    expect(await store.hasSupersededCommand(MATCH_ID, PREFIX.commandId)).toBe(
      false,
    );
    expect(await store.hasSupersededCommand(MATCH_ID, 'never-sent')).toBe(
      false,
    );
  });

  it('throws MatchNotFoundError for an unknown match', async () => {
    await expect(
      store.hasSupersededCommand('no-such-match', ADVANCE.commandId),
    ).rejects.toBeInstanceOf(MatchNotFoundError);
  });

  it('refuses a superseded command id before writing the replacement branch', async () => {
    await store.appendCommandBatch(MATCH_ID, ADVANCE);
    await store.supersedeFrom(MATCH_ID, CUT, AT);

    const retry = await store.appendCommandBatch(
      MATCH_ID,
      ADVANCE_RETRY_ON_REPLACEMENT,
    );

    expect(retry).toEqual({
      kind: 'integrity-conflict',
      commandId: ADVANCE.commandId,
      superseded: true,
    });
    expect(await liveSequences()).toEqual([0, 1]);
    expect(await store.getCommandReceipt(MATCH_ID, ADVANCE.commandId)).toBe(
      null,
    );
    expect(
      (await store.listPendingPublications(MATCH_ID)).map(
        (row) => row.sequence,
      ),
    ).toEqual([0, 1]);
    // The cut is still free for a genuinely new command.
    expect(
      (
        await store.appendCommandBatch(MATCH_ID, {
          commandId: 'intent-fresh',
          actorId: 'p1',
          expectedRevision: CUT,
          events: [event(2, 'evt-2-fresh')],
          intentFingerprint: 'intent:v1:fresh',
        })
      ).kind,
    ).toBe('committed');
  });

  it('refuses a fingerprinted retry of an id archived without a fingerprint', async () => {
    await store.appendCommandBatch(MATCH_ID, {
      ...ADVANCE,
      intentFingerprint: undefined,
    });
    await store.supersedeFrom(MATCH_ID, CUT, AT);
    const retry = await store.appendCommandBatch(
      MATCH_ID,
      ADVANCE_RETRY_ON_REPLACEMENT,
    );
    expect(retry.kind).toBe('integrity-conflict');
    expect(await liveSequences()).toEqual([0, 1]);
  });

  it('refuses an unfingerprinted retry of an id archived with a fingerprint', async () => {
    await store.appendCommandBatch(MATCH_ID, ADVANCE);
    await store.supersedeFrom(MATCH_ID, CUT, AT);
    const retry = await store.appendCommandBatch(MATCH_ID, {
      ...ADVANCE_RETRY_ON_REPLACEMENT,
      intentFingerprint: undefined,
    });
    expect(retry.kind).toBe('integrity-conflict');
    expect(await liveSequences()).toEqual([0, 1]);
  });

  it('keeps re-committing a generated id with no fingerprint after a rewind', async () => {
    const generated: IMatchCommandBatch = {
      commandId: 'evt:evt-2',
      actorId: 'p1',
      expectedRevision: CUT,
      events: [event(2)],
    };
    await store.appendCommandBatch(MATCH_ID, generated);
    await store.supersedeFrom(MATCH_ID, CUT, AT);
    expect(await store.hasSupersededCommand(MATCH_ID, 'evt:evt-2')).toBe(true);
    expect((await store.appendCommandBatch(MATCH_ID, generated)).kind).toBe(
      'committed',
    );
    expect(await liveSequences()).toEqual([0, 1, 2]);
  });
});

describe('DurableMatchStore request fingerprint persistence', () => {
  let dir: string;
  let dbPath: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'superseded-command-'));
    dbPath = path.join(dir, 'matches.db');
  });

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function columns(table: string): string[] {
    const raw = new Database(dbPath);
    try {
      return (
        raw.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]
      ).map((column) => column.name);
    } finally {
      raw.close();
    }
  }

  it('archives the fingerprint and keeps the refusal across a reopen', async () => {
    const first = new DurableMatchStore({ path: dbPath });
    await first.createMatch(meta());
    await first.appendCommandBatch(MATCH_ID, PREFIX);
    await first.appendCommandBatch(MATCH_ID, {
      ...ADVANCE,
      servedBranchId: 'branch-1',
    });
    await first.supersedeFrom(MATCH_ID, CUT, AT);
    first.close();

    const raw = new Database(dbPath);
    try {
      expect(
        raw
          .prepare(
            `SELECT intent_fingerprint AS fp, served_branch_id AS branch FROM ${RECEIPTS_SUPERSEDED_TABLE}
              WHERE match_id = ? AND command_id = ?`,
          )
          .get(MATCH_ID, ADVANCE.commandId),
      ).toEqual({ fp: 'intent:v1:advance-phase', branch: 'branch-1' });
    } finally {
      raw.close();
    }

    const reopened = new DurableMatchStore({ path: dbPath });
    try {
      expect(
        await reopened.hasSupersededCommand(MATCH_ID, ADVANCE.commandId),
      ).toBe(true);
      expect(
        (
          await reopened.appendCommandBatch(
            MATCH_ID,
            ADVANCE_RETRY_ON_REPLACEMENT,
          )
        ).kind,
      ).toBe('integrity-conflict');
      expect(
        (await reopened.getEvents(MATCH_ID)).map((row) => row.sequence),
      ).toEqual([0, 1]);
    } finally {
      reopened.close();
    }
  });

  it('the supersession migration alone upgrades older sibling tables for the next rewind', () => {
    new DurableMatchStore({ path: dbPath }).close();
    const raw = new Database(dbPath);
    try {
      raw.exec(
        `ALTER TABLE ${RECEIPTS_SUPERSEDED_TABLE} DROP COLUMN intent_fingerprint`,
      );
      migrateMatchStoreSupersession(raw);
      expect(columns(RECEIPTS_SUPERSEDED_TABLE)).toContain(
        'intent_fingerprint',
      );
    } finally {
      raw.close();
    }
  });

  it('migrates a file whose receipt tables predate the fingerprint column', async () => {
    // Open once so every table exists, then rebuild both receipt tables in
    // their pre-fingerprint shape and seed a receipt the old code wrote.
    new DurableMatchStore({ path: dbPath }).close();
    const raw = new Database(dbPath);
    raw.pragma('foreign_keys = OFF');
    raw.exec(`
      DROP TABLE mp_command_receipts;
      CREATE TABLE mp_command_receipts (
        match_id       TEXT NOT NULL,
        command_id     TEXT NOT NULL,
        actor_id       TEXT NOT NULL,
        first_revision INTEGER NOT NULL,
        last_revision  INTEGER NOT NULL,
        event_count    INTEGER NOT NULL,
        fingerprint    TEXT NOT NULL,
        post_digest    TEXT,
        committed_at   TEXT NOT NULL,
        PRIMARY KEY (match_id, command_id),
        FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
      );
      DROP TABLE ${RECEIPTS_SUPERSEDED_TABLE};
      CREATE TABLE ${RECEIPTS_SUPERSEDED_TABLE} (
        match_id       TEXT NOT NULL,
        command_id     TEXT NOT NULL,
        actor_id       TEXT NOT NULL,
        first_revision INTEGER NOT NULL,
        last_revision  INTEGER NOT NULL,
        event_count    INTEGER NOT NULL,
        fingerprint    TEXT NOT NULL,
        post_digest    TEXT,
        committed_at   TEXT NOT NULL,
        superseded_at  TEXT NOT NULL,
        FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
      );
    `);
    raw
      .prepare(
        `INSERT INTO mp_matches
           (match_id, status, room_code, created_at, updated_at, meta_json)
         VALUES (?, 'active', NULL, ?, ?, ?)`,
      )
      .run(MATCH_ID, AT, AT, JSON.stringify(meta()));
    const insertEvent = raw.prepare(
      `INSERT INTO mp_match_events (match_id, sequence, event_json)
       VALUES (?, ?, ?)`,
    );
    for (const row of [event(0), event(1), event(2), event(3)]) {
      insertEvent.run(MATCH_ID, row.sequence, JSON.stringify(row));
    }
    const legacy = { ...ADVANCE, intentFingerprint: undefined };
    raw
      .prepare(
        `INSERT INTO mp_command_receipts
           (match_id, command_id, actor_id, first_revision, last_revision,
            event_count, fingerprint, post_digest, committed_at)
         VALUES (?, ?, ?, 2, 3, 2, ?, NULL, ?)`,
      )
      .run(
        MATCH_ID,
        ADVANCE.commandId,
        ADVANCE.actorId,
        matchCommandFingerprint(legacy),
        AT,
      );
    raw.close();

    const store = new DurableMatchStore({ path: dbPath });
    try {
      const receipt = await store.getCommandReceipt(
        MATCH_ID,
        ADVANCE.commandId,
      );
      expect(Object.keys(receipt!)).not.toContain('intentFingerprint');
      expect((await store.appendCommandBatch(MATCH_ID, ADVANCE)).kind).toBe(
        'duplicate-command',
      );
      await store.supersedeFrom(MATCH_ID, CUT, AT);
      expect(
        await store.hasSupersededCommand(MATCH_ID, ADVANCE.commandId),
      ).toBe(true);
    } finally {
      store.close();
    }
    expect(columns('mp_command_receipts')).toContain('intent_fingerprint');
    expect(columns(RECEIPTS_SUPERSEDED_TABLE)).toContain('intent_fingerprint');
    expect(columns('mp_command_receipts')).toContain('served_branch_id');
    expect(columns(RECEIPTS_SUPERSEDED_TABLE)).toContain('served_branch_id');

    // A second open must not try to add the column again.
    expect(() => new DurableMatchStore({ path: dbPath }).close()).not.toThrow();
  });
});
