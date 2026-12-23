/**
 * DurableMatchStore unit + contract tests — harden-multiplayer-transport
 * (M2), tasks 1.x.
 *
 * The durable store is exercised against the SAME contract as
 * `InMemoryMatchStore` (round-trip meta + event log, sequence-collision
 * rejection, ascending-order guarantee, idempotent close) plus its own
 * durability behaviors: survives a re-open, transactional append,
 * active-match enumeration, and 7-day retention pruning.
 *
 * Every store in this suite is opened at `:memory:` so the tests never
 * touch disk; `:memory:` still exercises the full SQLite transactional
 * path including the `(match_id, sequence)` unique constraint.
 */

import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  RoomCodeCollisionError,
  MatchNotFoundError,
  MatchStoreSequenceCollisionError,
  type IMatchMeta,
  type IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import {
  CombatEndReason,
  type ICombatOutcome,
} from '@/types/combat/CombatOutcome';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  COMPLETED_MATCH_RETENTION_MS,
  DurableMatchStore,
  _setFailAtHeadUpdateForTests,
} from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';

function makeMeta(
  matchId: string,
  overrides: Partial<IMatchMeta> = {},
): IMatchMeta {
  const now = new Date().toISOString();
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'lobby',
    createdAt: now,
    updatedAt: now,
    config: { mapRadius: 8, turnLimit: 20 },
    ...overrides,
  };
}

function makeEvent(matchId: string, sequence: number): IGameEvent {
  return {
    id: `evt-${sequence}`,
    gameId: matchId,
    sequence,
    timestamp: new Date().toISOString(),
    type: GameEventType.PhaseChanged,
    turn: 1,
    phase: GamePhase.Initiative,
    payload: {
      fromPhase: GamePhase.Initiative,
      toPhase: GamePhase.Movement,
    },
  } as IGameEvent;
}

function makeOutcome(matchId: string): ICombatOutcome {
  return {
    version: 1,
    matchId,
    contractId: null,
    scenarioId: null,
    endReason: CombatEndReason.Destruction,
    report: {} as ICombatOutcome['report'],
    unitDeltas: [],
    capturedAt: '2026-08-29T12:00:00.000Z',
  };
}

describe('DurableMatchStore', () => {
  let store: DurableMatchStore;

  beforeEach(() => {
    store = new DurableMatchStore({ path: ':memory:' });
  });

  afterEach(() => {
    store.close();
  });

  // ---------------------------------------------------------------------------
  // IMatchStore contract — same shape as InMemoryMatchStore.test.ts
  // ---------------------------------------------------------------------------

  it('creates a match and exposes meta', async () => {
    await store.createMatch(makeMeta('m-1'));
    const got = await store.getMatchMeta('m-1');
    expect(got.matchId).toBe('m-1');
    expect(store.size()).toBe(1);
  });

  it('rejects duplicate createMatch with the same id', async () => {
    await store.createMatch(makeMeta('dup'));
    await expect(store.createMatch(makeMeta('dup'))).rejects.toThrow(
      /already exists/,
    );
  });

  it('appends events in ascending order', async () => {
    await store.createMatch(makeMeta('m-2'));
    await store.appendEvent('m-2', makeEvent('m-2', 0));
    await store.appendEvent('m-2', makeEvent('m-2', 1));
    await store.appendEvent('m-2', makeEvent('m-2', 2));
    const events = await store.getEvents('m-2');
    expect(events.map((e) => e.sequence)).toEqual([0, 1, 2]);
  });

  it('rejects a sequence collision with MatchStoreSequenceCollisionError', async () => {
    await store.createMatch(makeMeta('m-3'));
    await store.appendEvent('m-3', makeEvent('m-3', 0));
    await expect(
      store.appendEvent('m-3', makeEvent('m-3', 0)),
    ).rejects.toBeInstanceOf(MatchStoreSequenceCollisionError);
  });

  it('leaves the store untouched after a rejected colliding append', async () => {
    await store.createMatch(makeMeta('m-3b'));
    await store.appendEvent('m-3b', makeEvent('m-3b', 0));
    await expect(
      store.appendEvent('m-3b', makeEvent('m-3b', 0)),
    ).rejects.toBeInstanceOf(MatchStoreSequenceCollisionError);
    const events = await store.getEvents('m-3b');
    expect(events).toHaveLength(1); // the colliding write did not land
  });

  it('returns events filtered by fromSeq', async () => {
    await store.createMatch(makeMeta('m-4'));
    for (let i = 0; i < 5; i++) {
      await store.appendEvent('m-4', makeEvent('m-4', i));
    }
    const tail = await store.getEvents('m-4', 3);
    expect(tail.map((e) => e.sequence)).toEqual([3, 4]);
  });

  it('throws MatchNotFoundError for an unknown match', async () => {
    await expect(store.getEvents('nope')).rejects.toBeInstanceOf(
      MatchNotFoundError,
    );
    await expect(store.getMatchMeta('nope')).rejects.toBeInstanceOf(
      MatchNotFoundError,
    );
    await expect(
      store.appendEvent('nope', makeEvent('nope', 0)),
    ).rejects.toBeInstanceOf(MatchNotFoundError);
  });

  it('updateMatchMeta merges patch + bumps updatedAt', async () => {
    await store.createMatch(makeMeta('m-5'));
    const before = await store.getMatchMeta('m-5');
    await new Promise((r) => setTimeout(r, 5));
    await store.updateMatchMeta('m-5', { status: 'active' });
    const after = await store.getMatchMeta('m-5');
    expect(after.status).toBe('active');
    expect(after.updatedAt >= before.updatedAt).toBe(true);
  });

  it('updateMatchMeta clears roomCode on explicit null', async () => {
    await store.createMatch(makeMeta('m-5b', { roomCode: 'ABC123' }));
    await store.updateMatchMeta('m-5b', { roomCode: null });
    const after = await store.getMatchMeta('m-5b');
    expect(after.roomCode).toBeUndefined();
  });

  it('closeMatch is idempotent and flips status to completed', async () => {
    await store.createMatch(makeMeta('m-6'));
    await store.closeMatch('m-6');
    await store.closeMatch('m-6'); // must not throw
    const meta = await store.getMatchMeta('m-6');
    expect(meta.status).toBe('completed');
  });

  it('closeMatch on an unknown match is a no-op', async () => {
    await expect(store.closeMatch('ghost')).resolves.toBeUndefined();
  });

  it('resolves a match by its room code only while in lobby', async () => {
    await store.createMatch(makeMeta('m-7', { roomCode: 'ROOM01' }));
    const found = await store.getMatchByRoomCode('room01');
    expect(found?.matchId).toBe('m-7');
    // Once active the invite stops resolving.
    await store.updateMatchMeta('m-7', { status: 'active' });
    expect(await store.getMatchByRoomCode('room01')).toBeNull();
  });

  // ---------------------------------------------------------------------------
  // Durability — survives a re-open against the same on-disk file
  // ---------------------------------------------------------------------------

  it('leaves no trace of a batch that failed mid-transaction, across a reopen', async () => {
    // The crash-BEFORE-commit case, proven against a real file rather
    // than an in-memory handle - because the property being tested is
    // what SURVIVES, and an in-memory store cannot answer that.
    //
    // A batch that fails partway must leave the stream exactly where it
    // was. The dangerous failure is not the throw; it is a half-written
    // command that a later reader cannot distinguish from a command
    // which legitimately produced fewer events.
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dbPath = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'mp-durable-crash-')),
      'matches.db',
    );

    const first = new DurableMatchStore({ path: dbPath });
    await first.createMatch(makeMeta('crash-1', { status: 'active' }));

    const committed = await first.appendCommandBatch!('crash-1', {
      commandId: 'good-command',
      actorId: 'p1',
      expectedRevision: 0,
      events: [
        makeEvent('crash-1', 0),
        makeEvent('crash-1', 1),
        makeEvent('crash-1', 2),
      ],
    });
    expect(committed.kind).toBe('committed');

    // Now a batch whose SECOND event cannot be serialized. The first
    // insert of the transaction succeeds; the second throws inside it.
    const poisoned = makeEvent('crash-1', 4) as unknown as Record<
      string,
      unknown
    >;
    // A BigInt is valid in memory and fatal to `JSON.stringify`, so the
    // failure lands mid-transaction rather than being caught up front.
    poisoned.poison = BigInt(1);

    let failed = false;
    try {
      await first.appendCommandBatch!('crash-1', {
        commandId: 'doomed-command',
        actorId: 'p1',
        expectedRevision: 3,
        events: [makeEvent('crash-1', 3), poisoned as unknown as IGameEvent],
      });
    } catch {
      failed = true;
    }
    // NO FALSE SUCCESS: the call must not have handed back a receipt.
    expect(failed).toBe(true);
    first.close();

    // Re-open the same file: this is what a restarted process sees.
    const second = new DurableMatchStore({ path: dbPath });
    const events = await second.getEvents('crash-1');

    // Only the good command survives. Not one event of the doomed batch
    // is present - including its FIRST event, which had already been
    // inserted when the second one threw.
    expect(events.map((e) => e.sequence)).toEqual([0, 1, 2]);

    // And the doomed command id is free: a retry is a fresh command, not
    // a duplicate of a half-written one.
    const retry = await second.appendCommandBatch!('crash-1', {
      commandId: 'doomed-command',
      actorId: 'p1',
      expectedRevision: 3,
      events: [makeEvent('crash-1', 3)],
    });
    expect(retry.kind).toBe('committed');
    second.close();
  });

  it('a crash at the head-update statement takes the whole batch down, across a reopen', async () => {
    // Umbrella 3.2's fourth named seam: the failure lands AFTER the
    // event, outbox, and receipt inserts and BEFORE the head update.
    // Everything above it must roll back - a receipt without a head
    // bump would be a command a later reader half-believes happened.
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dbPath = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'mp-durable-head-crash-')),
      'matches.db',
    );

    const first = new DurableMatchStore({ path: dbPath });
    await first.createMatch(makeMeta('head-crash-1', { status: 'active' }));

    const committed = await first.appendCommandBatch!('head-crash-1', {
      commandId: 'good-command',
      actorId: 'p1',
      expectedRevision: 0,
      events: [makeEvent('head-crash-1', 0)],
    });
    expect(committed.kind).toBe('committed');

    _setFailAtHeadUpdateForTests(true);
    let failed = false;
    try {
      await first.appendCommandBatch!('head-crash-1', {
        commandId: 'doomed-command',
        actorId: 'p1',
        expectedRevision: 1,
        events: [makeEvent('head-crash-1', 1), makeEvent('head-crash-1', 2)],
      });
    } catch {
      failed = true;
    } finally {
      _setFailAtHeadUpdateForTests(false);
    }
    expect(failed).toBe(true);

    // NO RECEIPT: the doomed command must not be answerable, even
    // though its receipt INSERT had already run when the seam fired.
    expect(
      await first.getCommandReceipt!('head-crash-1', 'doomed-command'),
    ).toBeNull();
    first.close();

    const second = new DurableMatchStore({ path: dbPath });
    // Only the good command's event survives the reopen.
    expect(
      (await second.getEvents('head-crash-1')).map((e) => e.sequence),
    ).toEqual([0]);
    expect(
      await second.getCommandReceipt!('head-crash-1', 'doomed-command'),
    ).toBeNull();

    // The identity is free: the retry commits cleanly at the same head.
    const retry = await second.appendCommandBatch!('head-crash-1', {
      commandId: 'doomed-command',
      actorId: 'p1',
      expectedRevision: 1,
      events: [makeEvent('head-crash-1', 1)],
    });
    expect(retry.kind).toBe('committed');
    second.close();
  });

  it('keeps a terminal outcome row atomic, durable, and write-once', async () => {
    // The outcome INSERT runs after the event INSERTs. A duplicate
    // outcome therefore proves the transaction, not just the row:
    // reopen must retain the first batch and none of the doomed one.
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dbPath = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'mp-outcome-outbox-')),
      'matches.db',
    );
    const matchId = 'outcome-atomic';
    const first = new DurableMatchStore({ path: dbPath });
    try {
      await first.createMatch(makeMeta(matchId, { status: 'active' }));
      const committed = await first.appendCommandBatch!(matchId, {
        commandId: 'terminal-command',
        actorId: 'p1',
        expectedRevision: 0,
        events: [makeEvent(matchId, 0)],
        combatOutcome: {
          outcomeId: matchId,
          outcomeVersion: 1,
          outcome: makeOutcome(matchId),
        },
      });
      expect(committed.kind).toBe('committed');
      expect(await first.getCombatOutcomeOutbox(matchId)).toEqual(
        expect.objectContaining({
          outcomeId: matchId,
          outcomeVersion: 1,
          publishedAt: null,
        }),
      );

      await expect(
        first.appendCommandBatch!(matchId, {
          commandId: 'second-terminal-command',
          actorId: 'p1',
          expectedRevision: 1,
          events: [makeEvent(matchId, 1)],
          combatOutcome: {
            outcomeId: matchId,
            outcomeVersion: 1,
            outcome: makeOutcome(matchId),
          },
        }),
      ).rejects.toThrow();
    } finally {
      first.close();
    }

    const reopened = new DurableMatchStore({ path: dbPath });
    try {
      expect(
        (await reopened.getEvents(matchId)).map((event) => event.sequence),
      ).toEqual([0]);
      const row = await reopened.getCombatOutcomeOutbox(matchId);
      expect(row?.outcome.matchId).toBe(matchId);
      expect(row?.publishedAt).toBeNull();

      await reopened.markCombatOutcomePublished(matchId, matchId);
      expect(
        (await reopened.getCombatOutcomeOutbox(matchId))?.publishedAt,
      ).toEqual(expect.any(String));
    } finally {
      reopened.close();
      fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
    }
  });

  it('survives a process restart (re-open) with the full event log intact', async () => {
    const fs = await import('node:fs');
    const os = await import('node:os');
    const path = await import('node:path');
    const dbPath = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'mp-durable-')),
      'matches.db',
    );

    const first = new DurableMatchStore({ path: dbPath });
    await first.createMatch(makeMeta('restart-1', { status: 'active' }));
    for (let i = 0; i < 30; i++) {
      await first.appendEvent('restart-1', makeEvent('restart-1', i));
    }
    first.close();

    // Re-open: the durable store reads the same SQLite file.
    const second = new DurableMatchStore({ path: dbPath });
    const meta = await second.getMatchMeta('restart-1');
    expect(meta.matchId).toBe('restart-1');
    const events = await second.getEvents('restart-1');
    expect(events.map((e) => e.sequence)).toEqual(
      Array.from({ length: 30 }, (_, i) => i),
    );
    second.close();

    fs.rmSync(path.dirname(dbPath), { recursive: true, force: true });
  });

  // ---------------------------------------------------------------------------
  // Recovery surface — listActiveMatches
  // ---------------------------------------------------------------------------

  it('enumerates only active matches via listActiveMatches', async () => {
    await store.createMatch(makeMeta('lobby-m', { status: 'lobby' }));
    await store.createMatch(makeMeta('active-1', { status: 'active' }));
    await store.createMatch(makeMeta('active-2', { status: 'active' }));
    await store.createMatch(makeMeta('done-m', { status: 'active' }));
    await store.closeMatch('done-m');
    const active = await store.listActiveMatches();
    expect(active.map((m) => m.matchId).sort()).toEqual([
      'active-1',
      'active-2',
    ]);
  });

  // ---------------------------------------------------------------------------
  // Retention — 7-day prune of completed matches
  // ---------------------------------------------------------------------------

  it('prunes completed matches older than the 7-day retention window', async () => {
    const now = Date.now();
    const old = new Date(
      now - COMPLETED_MATCH_RETENTION_MS - 60_000,
    ).toISOString();
    // Setup only (create-status guard): complete through the store, age the row.
    await store.createMatch(makeMeta('stale', { status: 'active' }));
    await store.closeMatch('stale');
    store
      .getDatabase()
      .prepare('UPDATE mp_matches SET updated_at = ? WHERE match_id = ?')
      .run(old, 'stale');
    await store.createMatch(makeMeta('fresh', { status: 'active' }));
    await store.closeMatch('fresh');
    await store.createMatch(makeMeta('live', { status: 'active' }));

    const pruned = store.pruneExpiredMatches(now);
    expect(pruned).toBe(1);
    expect(store.size()).toBe(2);
    await expect(store.getMatchMeta('stale')).rejects.toBeInstanceOf(
      MatchNotFoundError,
    );
    await expect(store.getMatchMeta('fresh')).resolves.toBeDefined();
  });
});

// ---------------------------------------------------------------------------
// P2CG1C prepared create and progression reservation
// ---------------------------------------------------------------------------

describe('DurableMatchStore prepared create and progression reservation (P2CG1C)', () => {
  let dir: string;
  let dbPath: string;
  let store: DurableMatchStore;
  let other: Database.Database;

  beforeEach(() => {
    dir = mkdtempSync(path.join(tmpdir(), 'mp-prepared-'));
    dbPath = path.join(dir, 'matches.db');
    store = new DurableMatchStore({ path: dbPath });
    other = new Database(dbPath, { timeout: 0 });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    other.close();
    store.close();
    rmSync(dir, { recursive: true, force: true });
  });

  /** Rows another connection on the same file can see. */
  const committedMatches = (): number =>
    (
      other.prepare('SELECT COUNT(*) AS n FROM mp_matches').get() as {
        n: number;
      }
    ).n;

  /** Whether another connection can take the write lock right now. */
  function otherCanWrite(): boolean {
    try {
      other.exec('BEGIN IMMEDIATE');
      other.exec('ROLLBACK');
      return true;
    } catch (error) {
      expect(String(error)).toMatch(/SQLITE_BUSY|database is locked/);
      return false;
    }
  }

  it('offers both capabilities only on the durable store', () => {
    // Given
    const memory: IMatchStore = new InMemoryMatchStore({ quiet: true });
    // Then
    expect(typeof store.createMatchPrepared).toBe('function');
    expect(typeof store.reserveMatchProgression).toBe('function');
    expect(memory.createMatchPrepared).toBeUndefined();
    expect(memory.reserveMatchProgression).toBeUndefined();
  });

  it('commits meta and opening events inside one IMMEDIATE hold, visible to others only after COMMIT', async () => {
    // Given
    const meta = makeMeta('prepared-1', { status: 'active' });
    const db = store.getDatabase();
    const seen: unknown[] = [];
    const exec = db.exec.bind(db);
    jest.spyOn(db, 'exec').mockImplementation((sql: string) => {
      if (sql === 'COMMIT') {
        seen.push({
          own: store.size(),
          others: committedMatches(),
          otherCanWrite: otherCanWrite(),
        });
      }
      return exec(sql);
    });
    // When
    const result = store.createMatchPrepared(
      meta,
      [makeEvent('prepared-1', 0), makeEvent('prepared-1', 1)],
      () => {
        seen.push({ guardInTransaction: db.inTransaction });
        seen.push({ otherCanWrite: otherCanWrite() });
        return null;
      },
    );
    // Then
    expect(result).toEqual({ kind: 'committed' });
    expect(seen).toEqual([
      { guardInTransaction: true },
      { otherCanWrite: false },
      { own: 1, others: 0, otherCanWrite: false },
    ]);
    expect(db.inTransaction).toBe(false);
    expect(committedMatches()).toBe(1);
    expect(otherCanWrite()).toBe(true);
    expect(await store.getMatchMeta('prepared-1')).toEqual(meta);
    expect(
      (await store.getEvents('prepared-1')).map((event) => event.sequence),
    ).toEqual([0, 1]);
  });

  it('writes nothing when the guard refuses, throws, or answers a thenable', () => {
    // Given
    const db = store.getDatabase();
    const meta = makeMeta('prepared-refused');
    // When
    const refused = store.createMatchPrepared(meta, [], () => ({
      reason: 'drifted',
    }));
    const thrown = () =>
      store.createMatchPrepared(meta, [], () => {
        throw new Error('guard failed');
      });
    const thenable = () =>
      store.createMatchPrepared(meta, [], () => Promise.resolve(null));
    // Then
    expect(refused).toEqual({
      kind: 'refused',
      refusal: { reason: 'drifted' },
    });
    expect(thrown).toThrow('guard failed');
    expect(thenable).toThrow(/thenable/);
    expect(db.inTransaction).toBe(false);
    expect(committedMatches()).toBe(0);
    expect(otherCanWrite()).toBe(true);
  });

  it('refuses a borrowed transaction and a duplicate id without writing', async () => {
    // Given
    const db = store.getDatabase();
    await store.createMatch(makeMeta('dup-prepared'));
    // When
    const nested = () =>
      db.transaction(() =>
        store.createMatchPrepared(makeMeta('nested'), [], () => null),
      )();
    const duplicate = () =>
      store.createMatchPrepared(makeMeta('dup-prepared'), [], () => null);
    const nestedHold = () =>
      db.transaction(() => store.reserveMatchProgression())();
    // Then
    expect(nested).toThrow(/idle match connection/);
    expect(duplicate).toThrow(/already exists/);
    expect(nestedHold).toThrow(/idle match connection/);
    expect(db.inTransaction).toBe(false);
    expect(committedMatches()).toBe(1);
  });

  it('classifies a failed COMMIT by reading the row back', () => {
    // Given
    const db = store.getDatabase();
    const exec = db.exec.bind(db);
    const prepare = db.prepare.bind(db);
    let mode: 'refuse' | 'committed-then-throw' | 'refuse-unreadable' =
      'refuse';
    jest.spyOn(db, 'exec').mockImplementation((sql: string) => {
      if (sql !== 'COMMIT') return exec(sql);
      if (mode === 'committed-then-throw') exec(sql);
      throw new Error(`commit failed (${mode})`);
    });
    let unreadable = false;
    jest.spyOn(db, 'prepare').mockImplementation((sql: string) => {
      if (unreadable && sql.startsWith('SELECT * FROM mp_matches')) {
        throw new Error('readback failed');
      }
      return prepare(sql);
    });
    const create = (id: string, after?: () => void) =>
      store.createMatchPrepared(makeMeta(id), [], () => {
        after?.();
        return null;
      });
    // When / Then: refused COMMIT left the hold open; rollback, row absent.
    expect(() => create('not-committed')).toThrow('commit failed (refuse)');
    expect(db.inTransaction).toBe(false);
    expect(committedMatches()).toBe(0);
    // A COMMIT that landed but reported failure reads back as committed.
    mode = 'committed-then-throw';
    expect(create('landed')).toEqual({ kind: 'committed' });
    expect(committedMatches()).toBe(1);
    // An unreadable outcome is uncertain, carrying the original error.
    mode = 'refuse-unreadable';
    const uncertain = create('unknown', () => {
      unreadable = true;
    });
    expect(uncertain).toEqual({
      kind: 'uncertain',
      error: new Error('commit failed (refuse-unreadable)'),
    });
    expect(db.inTransaction).toBe(false);
    expect(committedMatches()).toBe(1);
  });

  it('holds the match connection for a progression reservation and never past its synchronous span', async () => {
    // Given
    const db = store.getDatabase();
    // When: an explicit release, twice.
    const held = store.reserveMatchProgression();
    const blockedWhileHeld = otherCanWrite();
    held.release();
    held.release();
    // Then
    expect(blockedWhileHeld).toBe(false);
    expect(db.inTransaction).toBe(false);
    expect(otherCanWrite()).toBe(true);
    // When: a forgotten hold, with a write made inside it.
    const forgotten = store.reserveMatchProgression();
    db.prepare(
      `INSERT INTO mp_matches
         (match_id, status, room_code, created_at, updated_at, meta_json)
       VALUES ('inside-hold', 'lobby', NULL, 'x', 'x', '{}')`,
    ).run();
    expect(otherCanWrite()).toBe(false);
    await Promise.resolve();
    // Then: the microtask rolled it back and a stale release is inert.
    expect(db.inTransaction).toBe(false);
    expect(otherCanWrite()).toBe(true);
    expect(committedMatches()).toBe(0);
    await store.createMatch(makeMeta('after-hold'));
    db.exec('BEGIN');
    forgotten.release();
    expect(db.inTransaction).toBe(true);
    db.exec('COMMIT');
    expect(committedMatches()).toBe(1);
  });
});

describe.each(['memory', 'durable'] as const)(
  '%s room-code ownership',
  (kind) => {
    let store: InMemoryMatchStore | DurableMatchStore;
    beforeEach(() => {
      store =
        kind === 'memory'
          ? new InMemoryMatchStore({ quiet: true })
          : new DurableMatchStore({ path: ':memory:' });
    });
    afterEach(() => {
      if (store instanceof DurableMatchStore) store.close();
    });

    it.each(['active', 'completed'] as const)(
      'clears metadata on creation and transition to %s',
      async (status) => {
        // No path creates a finished match, so creation is always `active`.
        await store.createMatch(
          makeMeta('created', { status: 'active', roomCode: 'ABC234' }),
        );
        expect((await store.getMatchMeta('created')).roomCode).toBeUndefined();
        await store.createMatch(makeMeta('changed', { roomCode: 'ABC234' }));
        await store.updateMatchMeta('changed', { seats: [] });
        expect((await store.getMatchMeta('changed')).roomCode).toBe('ABC234');
        await store.updateMatchMeta('changed', { status });
        expect((await store.getMatchMeta('changed')).roomCode).toBeUndefined();
        expect(await store.getMatchByRoomCode('ABC234')).toBeNull();
      },
    );

    it('rejects normalized duplicate creates and updates without changing either owner', async () => {
      await store.createMatch(makeMeta('owner', { roomCode: 'ABC234' }));
      await expect(
        store.createMatch(makeMeta('duplicate', { roomCode: 'abc-234' })),
      ).rejects.toBeInstanceOf(RoomCodeCollisionError);
      await expect(store.getMatchMeta('duplicate')).rejects.toBeInstanceOf(
        MatchNotFoundError,
      );
      await store.createMatch(makeMeta('other', { roomCode: 'DEF567' }));
      const before = await store.getMatchMeta('other');
      await expect(
        store.updateMatchMeta('other', { roomCode: 'abc-234', seats: [] }),
      ).rejects.toBeInstanceOf(RoomCodeCollisionError);
      expect(await store.getMatchMeta('other')).toEqual(before);
      expect((await store.getMatchByRoomCode('ABC234'))?.matchId).toBe('owner');
      expect((await store.getMatchByRoomCode('DEF567'))?.matchId).toBe('other');
    });

    it('close clears metadata and cannot orphan a reused code', async () => {
      await store.createMatch(makeMeta('first', { roomCode: 'ABC234' }));
      await store.closeMatch('first');
      expect((await store.getMatchMeta('first')).roomCode).toBeUndefined();
      await store.createMatch(makeMeta('second', { roomCode: 'ABC234' }));
      await store.closeMatch('first');
      expect((await store.getMatchByRoomCode('ABC234'))?.matchId).toBe(
        'second',
      );
    });
  },
);
it('migrates stale metadata and collisions before boot readers receive the store', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'match-room-boot-'));
  const file = path.join(dir, 'matches.sqlite');
  try {
    const seed = new DurableMatchStore({ path: file });
    await seed.createMatch(makeMeta('running', { status: 'active' }));
    await seed.createMatch(
      makeMeta('first', { roomCode: 'ABC234', createdAt: '2026-11-01' }),
    );
    const event = makeEvent('second', 0);
    await seed.createMatch(
      makeMeta('second', { roomCode: 'DEF567', createdAt: '2026-11-02' }),
      [event],
    );
    seed.close();
    const raw = new Database(file);
    raw.exec('DROP INDEX IF EXISTS idx_mp_matches_active_room_code');
    raw
      .prepare(
        'UPDATE mp_matches SET room_code = ?, meta_json = ? WHERE match_id = ?',
      )
      .run(
        'ABC234',
        JSON.stringify(
          makeMeta('second', { roomCode: 'ABC234', createdAt: '2026-11-02' }),
        ),
        'second',
      );
    raw
      .prepare('UPDATE mp_matches SET meta_json = ? WHERE match_id = ?')
      .run(
        JSON.stringify(
          makeMeta('running', { status: 'active', roomCode: 'STALE2' }),
        ),
        'running',
      );
    raw.close();
    for (let open = 0; open < 2; open++) {
      const recovered = new DurableMatchStore({ path: file });
      try {
        // These are the first reads available to MatchRecovery and CampaignHostRegistry.
        expect(
          (await recovered.listActiveMatches())[0].roomCode,
        ).toBeUndefined();
        expect(
          (await recovered.getMatchMeta('running')).roomCode,
        ).toBeUndefined();
        expect(
          (await recovered.getMatchMeta('second')).roomCode,
        ).toBeUndefined();
        expect(await recovered.getEvents('second')).toEqual([event]);
        expect((await recovered.getMatchByRoomCode('ABC234'))?.matchId).toBe(
          'first',
        );
      } finally {
        recovered.close();
      }
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
