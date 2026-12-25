/**
 * P11: match recovery folds once, builds its digest chain once, and boot
 * writes its checkpoints after the server listens.
 *
 * Every row compares against REFERENCE: a frozen copy of the recovery
 * binding as it stood at 8c8577add (parse refolds the cached events and
 * throws the cached state away, then the tail fold refolds base + tail).
 * The rows pin that today's recovery is byte-identical to it - recovered
 * session, event chain digests, and the checkpoint row it writes - for no
 * checkpoint, a checkpoint at every revision, a stale row, a corrupt row,
 * a row whose cached state no reducer of this log produces, the journal
 * arm, and a log carrying an automatic-fail PSR (the explicit
 * automaticFailure arm, with no target number).
 *
 * The boot rows pin Root's two conditions for moving the checkpoint write
 * after listen: every recovered match still gets its row, and a process
 * that dies between listen and the write recovers identically next boot.
 */

import Database from 'better-sqlite3';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameEvent,
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import { referenceRecoveryPort } from '@/lib/events/checkpoints/AuthorityRecovery';
import {
  BranchCheckpointCache,
  checkpointRecoveryPort,
} from '@/lib/events/checkpoints/AuthorityRecoveryPort';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { SQLiteReplayCheckpointRepository } from '@/lib/events/journal/SQLiteReplayCheckpointRepository';
import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { dropMatchRecord } from '@/lib/multiplayer/server/DurableMatchStore.record';
import {
  matchEventChainDigest,
  revisionForMatchSequence,
} from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { matchStoreHistoryReader } from '@/lib/multiplayer/server/MatchCheckpointHistory';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  createMatchSessionProjector,
  foldMatchSession,
  matchAuthoritativePipeline,
} from '@/lib/multiplayer/server/MatchSessionProjector';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  createPSRResolvedEvent,
  createPSRTriggeredEvent,
} from '@/utils/gameplay/gameEvents';
import { UnreadableStoredEventError } from '@/utils/gameplay/gameEvents/serialization';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  lockMovement,
  startGame,
} from '@/utils/gameplay/gameSession';
import { logger } from '@/utils/logger';

import { DurableMatchStore } from '../DurableMatchStore';
import {
  _setDefaultMatchStoreForTests,
  _resetDefaultMatchStore,
} from '../getDefaultMatchStore';
import {
  _resetMatchHostRegistry,
  bootstrapMultiplayerServer,
  getMatchHostRegistry,
  writeDeferredRecoveryCheckpoints,
} from '../MatchHostRegistry';
import { recoverActiveMatches } from '../MatchRecovery';

// Pass-through, so the chain-once row can count links. The bundler's
// export getters refuse jest.spyOn.
jest.mock(
  '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader',
  () => {
    const actual = jest.requireActual<
      typeof import('@/lib/multiplayer/server/history/matchStoreBranchSegmentReader')
    >('../history/matchStoreBranchSegmentReader');
    return {
      ...actual,
      matchEventChainDigest: jest.fn(actual.matchEventChainDigest),
    };
  },
);

const RECORDED_AT = '2026-11-19T00:00:00.000Z';

function unit(id: string, side: GameSide): IGameUnit {
  return {
    id,
    name: id,
    side,
    unitRef: id,
    pilotRef: `${id}-pilot`,
    gunnery: 4,
    piloting: 5,
  };
}

/**
 * A short played log with the F4 shape in it: the PSR resolution an
 * automatic fall writes. Since 9ed1e4e59 that is the explicit arm
 * `{ automaticFailure: true, passed: false }` with no target number
 * (buildPsrResolvedPayload); the old `targetNumber: Infinity` stored as
 * null, and the store now refuses it at append.
 */
function buildLog(matchId: string): readonly IGameEvent[] {
  let session = createGameSession(
    {
      mapRadius: 6,
      turnLimit: 5,
      victoryConditions: [],
      optionalRules: [],
      fogOfWar: true,
    },
    [unit('u-p1', GameSide.Player), unit('u-p2', GameSide.Opponent)],
    { id: matchId, createdAt: RECORDED_AT },
  );
  session = startGame(session, GameSide.Player);
  session = advancePhase(session);
  session = lockMovement(session, 'u-p1');
  session = lockMovement(session, 'u-p2');
  session = advancePhase(session);
  const { turn, phase } = session.currentState;
  const context = { gameId: matchId, turn, phase, unitId: 'u-p1' };
  session = appendEvent(
    session,
    createPSRTriggeredEvent({
      ...context,
      sequence: session.events.length,
      reason: 'gyro_destroyed',
      additionalModifier: 0,
      triggerSource: 'gyro',
    }),
  );
  session = appendEvent(
    session,
    createPSRResolvedEvent({
      ...context,
      sequence: session.events.length,
      automaticFailure: true,
      roll: 0,
      modifiers: 0,
      passed: false,
      reason: 'gyro_destroyed',
    }),
  );
  // The store hands back parsed JSON; the reader and the folds only ever
  // see that image.
  return JSON.parse(JSON.stringify(session.events)) as IGameEvent[];
}

function meta(matchId: string): IMatchMeta {
  return {
    matchId,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [
      { playerId: 'p1', side: 'player' },
      { playerId: 'p2', side: 'opponent' },
    ],
    status: 'active',
    createdAt: RECORDED_AT,
    updatedAt: RECORDED_AT,
    config: { mapRadius: 6, turnLimit: 5, fogOfWar: true },
  };
}

const MATCH_ID = 'match-tail-fold';
const EVENTS = buildLog(MATCH_ID);
const HEAD = revisionForMatchSequence(EVENTS[EVENTS.length - 1]!.sequence);

function prefixTo(
  events: readonly IGameEvent[],
  revision: number,
): readonly IGameEvent[] {
  return events.filter(
    (event) => revisionForMatchSequence(event.sequence) <= revision,
  );
}

function pipelineFor(matchId: string) {
  return matchAuthoritativePipeline(
    matchId,
    createMatchSessionProjector(matchId),
  );
}

function cache(): BranchCheckpointCache {
  return new BranchCheckpointCache(getSQLiteService().getDatabase());
}

async function writeLog(
  store: IMatchStore,
  matchId: string,
  events: readonly IGameEvent[],
): Promise<void> {
  await store.createMatch(meta(matchId));
  for (const event of events) await store.appendEvent(matchId, event);
}

/** A checkpoint row as production writes one, with any state. */
async function recordAt(
  store: IMatchStore,
  matchId: string,
  revision: number,
  state: IGameSession,
): Promise<void> {
  const digest = await matchStoreHistoryReader(store, matchId).chainDigestAt(
    revision,
  );
  if (digest === null) throw new Error(`no chain digest at ${revision}`);
  cache().record(pipelineFor(matchId), revision, digest, state, RECORDED_AT);
}

/**
 * REFERENCE: MatchRecovery's legacy-arm port call at 8c8577add, frozen.
 * Read-only - it records nothing - so it runs on the same database before
 * the recovery under test.
 */
async function referenceRecover(
  store: IMatchStore,
  matchId: string,
  headRevision: number,
): Promise<IGameSession> {
  const port = getSQLiteService().isInitialized()
    ? checkpointRecoveryPort<IGameEvent, IGameSession>({
        cache: cache(),
        pipeline: pipelineFor(matchId),
        headRevision,
        history: matchStoreHistoryReader(store, matchId),
        parse: (stateJson) =>
          foldMatchSession(
            matchId,
            (JSON.parse(stateJson) as IGameSession).events,
          ),
      })
    : referenceRecoveryPort<IGameEvent, IGameSession>();
  const verdict = await port({
    authorityId: matchId,
    emptyHistory: 'corrupt',
    read: (fromExclusive) => store.getEvents(matchId, fromExclusive),
    revisionOf: (event) => revisionForMatchSequence(event.sequence),
    integrityOf: (event) => ({
      revision: event.sequence,
      receiptId: event.id,
      previousDigest: null,
      digest: null,
    }),
    fold: (events, base) => foldMatchSession(matchId, events, base),
  });
  if (verdict.kind !== 'recovered') {
    throw new Error(`reference blocked: ${verdict.reason}`);
  }
  return verdict.state;
}

function chainDigests(events: readonly IGameEvent[]): readonly string[] {
  const out: string[] = [];
  let previous: string | null = null;
  for (const event of events) {
    previous = matchEventChainDigest(previous, event);
    out.push(previous);
  }
  return out;
}

interface ICheckpointRowBytes {
  readonly source_tail_digest: string;
  readonly state_digest: string;
  readonly state_json: string;
}

function rowAt(
  db: Database.Database,
  matchId: string,
  revision: number,
): ICheckpointRowBytes | undefined {
  const row = db
    .prepare(
      `SELECT source_tail_digest, state_digest, state_json
         FROM replay_checkpoints WHERE stream_id = ? AND revision = ?`,
    )
    .get(JSON.stringify(['match', matchId]), revision) as
    | ICheckpointRowBytes
    | undefined;
  // The driver's row object is not a plain object; compare its columns.
  return row === undefined ? undefined : { ...row };
}

function rowCount(db: Database.Database, matchId: string): number {
  return (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM replay_checkpoints WHERE stream_id = ?`,
      )
      .get(JSON.stringify(['match', matchId])) as { n: number }
  ).n;
}

/** The row today's recovery writes at the head, from REFERENCE's state. */
async function referenceRow(
  store: IMatchStore,
  matchId: string,
  state: IGameSession,
  headRevision: number,
): Promise<ICheckpointRowBytes> {
  const digest = await matchStoreHistoryReader(store, matchId).chainDigestAt(
    headRevision,
  );
  return {
    source_tail_digest: digest!,
    state_digest: digestReplayCheckpointState(state),
    state_json: canonicalizeJsonV1(state),
  };
}

let dir: string;
let store: DurableMatchStore;
/** Stores a simulated crash walked away from; closed after the row. */
const abandoned: DurableMatchStore[] = [];

async function openStores(): Promise<void> {
  getSQLiteService({ path: path.join(dir, 'checkpoints.db') }).initialize();
  store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
}

function closeStores(): void {
  store.close();
  resetSQLiteService();
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'match-tail-fold-'));
  resetSQLiteService();
  await openStores();
  await writeLog(store, MATCH_ID, EVENTS);
});

afterEach(async () => {
  _resetMatchHostRegistry();
  _resetDefaultMatchStore();
  closeStores();
  for (const old of abandoned.splice(0)) old.close();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

/** Recover through the door and hold it to REFERENCE, all three outputs. */
async function expectReferenceEquivalent(): Promise<void> {
  const reference = await referenceRecover(store, MATCH_ID, HEAD);
  const expectedRow = await referenceRow(store, MATCH_ID, reference, HEAD);
  // An oracle outside the cache code both sides share: any recovery of
  // this log, accelerated or not, is the full fold of it.
  expect(canonicalizeJsonV1(reference)).toBe(
    canonicalizeJsonV1(foldMatchSession(MATCH_ID, EVENTS)),
  );

  const result = await recoverActiveMatches(store);
  expect(result.failed).toStrictEqual([]);
  const recovered = result.hosts.get(MATCH_ID)!.getSessionForTests();

  expect(canonicalizeJsonV1(recovered)).toBe(canonicalizeJsonV1(reference));
  expect(chainDigests(recovered.events)).toStrictEqual(
    chainDigests(reference.events),
  );
  expect(rowAt(getSQLiteService().getDatabase(), MATCH_ID, HEAD)).toStrictEqual(
    expectedRow,
  );
}

/**
 * A row recorded for ANOTHER history at `revision`: valid bytes and digests,
 * but its source-tail digest is not this log's chain at that revision.
 */
async function recordOtherHistory(revision: number): Promise<void> {
  const other = buildLog('match-other-history').map((event) => ({
    ...event,
    gameId: MATCH_ID,
  }));
  const otherStore = new DurableMatchStore({
    path: path.join(dir, `other-${revision}.db`),
  });
  await writeLog(otherStore, MATCH_ID, other);
  const digest = await matchStoreHistoryReader(
    otherStore,
    MATCH_ID,
  ).chainDigestAt(revision);
  otherStore.close();
  cache().record(
    pipelineFor(MATCH_ID),
    revision,
    digest!,
    foldMatchSession(MATCH_ID, prefixTo(other, revision)),
    RECORDED_AT,
  );
}

/**
 * Tamper the row at `revision` so its bytes no longer hash to its digest.
 * Rows are write-once (an UPDATE trigger aborts), so a torn or tampered
 * row is a delete and a raw re-insert with the old digest. Folded, the
 * tampered events would change the session's config: a door that skipped
 * the digest check would recover a different match.
 */
function corruptRowAt(revision: number): void {
  const db = getSQLiteService().getDatabase();
  const row = db
    .prepare(`SELECT * FROM replay_checkpoints WHERE revision = ?`)
    .get(revision) as Record<string, unknown>;
  const state = JSON.parse(row.state_json as string) as IGameSession;
  const created = state.events[0]!;
  const createdPayload = created.payload as {
    config: { turnLimit: number };
  };
  const tampered = {
    ...state,
    events: [
      {
        ...created,
        payload: {
          ...createdPayload,
          config: {
            ...createdPayload.config,
            turnLimit: createdPayload.config.turnLimit + 7,
          },
        },
      },
      ...state.events.slice(1),
    ],
  };
  db.prepare(`DELETE FROM replay_checkpoints WHERE revision = ?`).run(revision);
  const columns = Object.keys(row);
  db.prepare(
    `INSERT INTO replay_checkpoints (${columns.join(', ')})
     VALUES (${columns.map(() => '?').join(', ')})`,
  ).run(
    ...columns.map((column) =>
      column === 'state_json' ? canonicalizeJsonV1(tampered) : row[column],
    ),
  );
}

describe('match recovery folds once and matches the frozen reference', () => {
  it('stores the automatic-fail PSR in the explicit arm, as production does', async () => {
    const stored = await store.getEvents(MATCH_ID, 0);
    const resolved = stored.find((event) => event.type === 'psr_resolved');
    expect(resolved?.payload).toMatchObject({
      automaticFailure: true,
      passed: false,
    });
    expect(resolved?.payload).not.toHaveProperty('targetNumber');
  });

  it('with no checkpoint', async () => {
    await expectReferenceEquivalent();
  });

  it.each(
    Array.from({ length: HEAD }, (_, index) => index + 1).map((revision) => [
      revision,
    ]),
  )('with a checkpoint at revision %i of the log', async (revision) => {
    await recordAt(
      store,
      MATCH_ID,
      revision,
      foldMatchSession(MATCH_ID, prefixTo(EVENTS, revision)),
    );
    await expectReferenceEquivalent();
  });

  it('with a stale row recorded for a history this log does not hold', async () => {
    // Same revision, a different history: the live chain cannot attest it.
    await recordOtherHistory(HEAD - 2);
    await expectReferenceEquivalent();
  });

  it('with a corrupt row whose bytes no longer hash to their digest', async () => {
    await recordAt(
      store,
      MATCH_ID,
      HEAD - 1,
      foldMatchSession(MATCH_ID, prefixTo(EVENTS, HEAD - 1)),
    );
    corruptRowAt(HEAD - 1);
    await expectReferenceEquivalent();
  });

  /** A row recorded under another reducer: digests hold, state does not. */
  async function recordDrifted(revision: number): Promise<void> {
    const honest = foldMatchSession(MATCH_ID, prefixTo(EVENTS, revision));
    await recordAt(store, MATCH_ID, revision, {
      ...honest,
      currentState: { ...honest.currentState, turn: 99 },
    });
  }

  it('with a valid row whose cached state the log does not fold to', async () => {
    // Recovery must take only the events from the row.
    await recordDrifted(HEAD - 2);
    await expectReferenceEquivalent();
  });

  /**
   * A row recorded at this head before a rules fix. The match was restarted
   * once without a move, then again on the new version.
   */
  it('opens a match whose head slot was recorded by earlier rules', async () => {
    await recordDrifted(HEAD);
    const db = getSQLiteService().getDatabase();
    const occupant = rowAt(db, MATCH_ID, HEAD);
    const current = canonicalizeJsonV1(foldMatchSession(MATCH_ID, EVENTS));
    for (const options of [{}, { deferCheckpointWrites: true }]) {
      const result = await recoverActiveMatches(
        store,
        undefined,
        undefined,
        options,
      );
      expect(result.failed).toStrictEqual([]);
      expect(
        canonicalizeJsonV1(result.hosts.get(MATCH_ID)!.getSessionForTests()),
      ).toBe(current);
      for (const { write } of result.deferredCheckpointWrites ?? [])
        await write();
    }
    expect(rowAt(db, MATCH_ID, HEAD)).toStrictEqual(occupant);
  });

  /**
   * D-8 fail-closed (C4 ruling): a head slot holding a row that cannot
   * vouch for this history fails the match, inline and at boot, exactly as 8c8577add did: the
   * same duplicate-checkpoint error in the per-match catch, failed and
   * not blocked, no host, no quarantine, the match still active, and no
   * checkpoint write queued for it.
   */
  it.each([
    ['corrupt (bytes no longer hash to the digest)', 'corrupt'],
    ['attesting another history', 'unattested'],
  ])(
    'fails the match closed when the head slot holds a row %s',
    async (_label, occupant) => {
      if (occupant === 'corrupt') {
        await recordAt(
          store,
          MATCH_ID,
          HEAD,
          foldMatchSession(MATCH_ID, EVENTS),
        );
        corruptRowAt(HEAD);
      }
      if (occupant === 'unattested') await recordOtherHistory(HEAD);
      const warn = jest.spyOn(logger, 'warn');
      const rejections = (): unknown[] =>
        warn.mock.calls
          .filter(
            ([message]) =>
              message === `[MatchRecovery] failed to rebuild match ${MATCH_ID}`,
          )
          .map(([, error]) => error);
      const duplicate = {
        name: 'ReplayCheckpointError',
        code: 'duplicate-checkpoint',
        message:
          'A checkpoint already occupies this identity slot; discard it before re-recording',
      };
      try {
        const inline = await recoverActiveMatches(store);
        expect({
          failed: inline.failed,
          blocked: inline.blocked,
          host: inline.hosts.has(MATCH_ID),
        }).toStrictEqual({ failed: [MATCH_ID], blocked: [], host: false });
        expect(rejections()).toMatchObject([duplicate]);

        _setDefaultMatchStoreForTests(store);
        const boot = await bootstrapMultiplayerServer({
          deferCheckpointWrites: true,
        });
        expect({
          recovered: boot.recovered,
          failed: boot.failed,
        }).toStrictEqual({ recovered: 0, failed: 1 });
        expect(rejections()).toMatchObject([duplicate, duplicate]);
        expect(getMatchHostRegistry().get(MATCH_ID)).toBeNull();
        expect(getMatchHostRegistry().isQuarantined(MATCH_ID)).toBe(false);
        expect((await store.getMatchMeta(MATCH_ID)).status).toBe('active');
        // Nothing was queued for the failed match, and its row is untouched.
        expect(await writeDeferredRecoveryCheckpoints()).toStrictEqual({
          written: 0,
          failed: 0,
        });
        expect(rowCount(getSQLiteService().getDatabase(), MATCH_ID)).toBe(1);
      } finally {
        warn.mockRestore();
      }
    },
  );

  it('on the journal arm with a checkpoint behind the head', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    try {
      await store.seedJournalFromInitialEvents!(MATCH_ID, EVENTS);
    } finally {
      _setCombatJournalAuthorityModeForTests(null);
    }
    await recordAt(
      store,
      MATCH_ID,
      HEAD - 2,
      foldMatchSession(MATCH_ID, prefixTo(EVENTS, HEAD - 2)),
    );
    await expectReferenceEquivalent();
  });

  it.each([
    // An older match has no record to check.
    ['a match without a record', 0],
    // The check chains the log itself, to compare it with the stored digests.
    ['a recorded match', 1],
  ])(
    'builds the live chain once per recovery, before listen: %s',
    async (_name, recordChecks) => {
      if (recordChecks === 0) {
        const raw = new Database(path.join(dir, 'matches.db'));
        dropMatchRecord(raw, MATCH_ID);
        raw.close();
      }
      // Two candidates: the newest is not attested by this log, so the
      // offer reads a digest for each before taking the older one.
      await recordOtherHistory(HEAD - 1);
      await recordAt(
        store,
        MATCH_ID,
        HEAD - 3,
        foldMatchSession(MATCH_ID, prefixTo(EVENTS, HEAD - 3)),
      );
      const links = jest.mocked(matchEventChainDigest);
      links.mockClear();
      _setDefaultMatchStoreForTests(store);
      const boot = await bootstrapMultiplayerServer({
        deferCheckpointWrites: true,
      });
      expect(boot.failed).toBe(0);
      // Before listen: ONE build of the live chain, one link per event,
      // serving both of the offer's digests. 8c8577add built it once per
      // digest and again for the write, all before listen.
      expect(links).toHaveBeenCalledTimes(EVENTS.length * (1 + recordChecks));
      // After listen the row chains its own captured events, once.
      links.mockClear();
      expect(await boot.writeDeferredCheckpoints!()).toStrictEqual({
        written: 1,
        failed: 0,
      });
      expect(links).toHaveBeenCalledTimes(EVENTS.length);
    },
  );

  /**
   * The store, with one event appended to this match right after its first
   * read: on the legacy arm, between recovery's head read and its fold.
   */
  function storeAppendingAfterHeadRead(): IMatchStore {
    const late = EVENTS[EVENTS.length - 1]!;
    const raced: IGameEvent = {
      ...late,
      id: `${late.id}-raced`,
      sequence: late.sequence + 1,
    };
    let reads = 0;
    return new Proxy(store, {
      get(target, property) {
        if (property === 'getEvents') {
          return async (matchId: string, fromSeq?: number) => {
            const events = await target.getEvents(matchId, fromSeq);
            // The first read of this match is recovery's legacy head read.
            if (matchId === MATCH_ID && reads++ === 0) {
              await target.appendEvent(MATCH_ID, raced);
            }
            return events;
          };
        }
        const value: unknown = Reflect.get(target, property, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }

  /**
   * C4 N3: on the legacy arm the head comes from one read and the fold from
   * a later one. An append landing between them puts an event past the head
   * into the recovered session; a row at the head holding it would fold that
   * event twice when a later recovery offers it. Recovery serves the full
   * fold of the live log and records no row (the next recovery records one).
   * If the append landed before the head read instead, a row at the new head
   * would be written and this row would fail, so it checks its own timing.
   */
  it('records no row when an append lands between the head read and the fold', async () => {
    const result = await recoverActiveMatches(storeAppendingAfterHeadRead());
    expect(result.failed).toStrictEqual([]);
    const live = await store.getEvents(MATCH_ID, 0);
    expect(live).toHaveLength(EVENTS.length + 1);
    expect(
      canonicalizeJsonV1(result.hosts.get(MATCH_ID)!.getSessionForTests()),
    ).toBe(canonicalizeJsonV1(foldMatchSession(MATCH_ID, live)));
    expect(rowCount(getSQLiteService().getDatabase(), MATCH_ID)).toBe(0);
  });

  /**
   * The same race at boot, with the head slot already holding this log's
   * own row (a restart with no moves, then one append in flight). The slot
   * check before listen must judge the claim the deferred write would
   * make, which is no claim: the session runs past the head. Checking the
   * session against the occupant instead would refuse a healthy match as
   * a duplicate. If the append landed before the head read, the drain
   * would record a second row at the new head and this row would fail.
   */
  it('at boot, the same race neither fails on the head occupant nor records a row', async () => {
    await recordAt(store, MATCH_ID, HEAD, foldMatchSession(MATCH_ID, EVENTS));
    const db = getSQLiteService().getDatabase();
    const occupant = rowAt(db, MATCH_ID, HEAD);
    const result = await recoverActiveMatches(
      storeAppendingAfterHeadRead(),
      undefined,
      undefined,
      { deferCheckpointWrites: true },
    );
    expect(result.failed).toStrictEqual([]);
    const live = await store.getEvents(MATCH_ID, 0);
    expect(live).toHaveLength(EVENTS.length + 1);
    expect(
      canonicalizeJsonV1(result.hosts.get(MATCH_ID)!.getSessionForTests()),
    ).toBe(canonicalizeJsonV1(foldMatchSession(MATCH_ID, live)));
    expect(result.deferredCheckpointWrites).toHaveLength(1);
    for (const { write } of result.deferredCheckpointWrites!) await write();
    expect(rowCount(db, MATCH_ID)).toBe(1);
    expect(rowAt(db, MATCH_ID, HEAD)).toStrictEqual(occupant);
  });
});

describe('boot writes checkpoints after listen', () => {
  const MATCH_IDS = ['match-boot-a', 'match-boot-b', 'match-boot-c'];

  async function seedBootMatches(): Promise<
    ReadonlyMap<string, readonly IGameEvent[]>
  > {
    const logs = new Map<string, readonly IGameEvent[]>();
    for (const matchId of MATCH_IDS) {
      const events = buildLog(matchId);
      await writeLog(store, matchId, events);
      logs.set(matchId, events);
    }
    // The fixture's own match is active too; boot recovers all four.
    logs.set(MATCH_ID, EVENTS);
    return logs;
  }

  function headOf(events: readonly IGameEvent[]): number {
    return revisionForMatchSequence(events[events.length - 1]!.sequence);
  }

  it('writes no row before the drain and one row per recovered match after it', async () => {
    const logs = await seedBootMatches();
    const expected = new Map<string, ICheckpointRowBytes>();
    for (const [matchId, events] of Array.from(logs)) {
      const state = await referenceRecover(store, matchId, headOf(events));
      expected.set(
        matchId,
        await referenceRow(store, matchId, state, headOf(events)),
      );
    }
    _setDefaultMatchStoreForTests(store);

    const boot = await bootstrapMultiplayerServer({
      deferCheckpointWrites: true,
    });
    // The drain server.js runs after listen rides on the boot result.
    expect(boot).toStrictEqual({
      recovered: logs.size,
      failed: 0,
      writeDeferredCheckpoints: writeDeferredRecoveryCheckpoints,
    });
    const db = getSQLiteService().getDatabase();
    // Recovery is done and nothing is written: this is the listen point.
    for (const matchId of Array.from(logs.keys())) {
      expect(rowCount(db, matchId)).toBe(0);
    }
    // The live game moves on before the writes run; each row still
    // describes the head its match was recovered to.
    const late = EVENTS[EVENTS.length - 1]!;
    await store.appendEvent(MATCH_ID, {
      ...late,
      id: `${late.id}-after-listen`,
      sequence: late.sequence + 1,
    });

    expect(await boot.writeDeferredCheckpoints!()).toStrictEqual({
      written: logs.size,
      failed: 0,
    });
    for (const [matchId, events] of Array.from(logs)) {
      expect(rowCount(db, matchId)).toBe(1);
      expect(rowAt(db, matchId, headOf(events))).toStrictEqual(
        expected.get(matchId),
      );
    }
    // Drained: a second call has nothing left to write.
    expect(await writeDeferredRecoveryCheckpoints()).toStrictEqual({
      written: 0,
      failed: 0,
    });
  });

  it('lets pending I/O run between checkpoint writes', async () => {
    const logs = await seedBootMatches();
    _setDefaultMatchStoreForTests(store);
    const boot = await bootstrapMultiplayerServer({
      deferCheckpointWrites: true,
    });
    // Each write is synchronous work over a whole session. A socket or
    // request that arrives during the drain must run before the next
    // write, not after all of them.
    const order: string[] = [];
    const record = jest
      .spyOn(BranchCheckpointCache.prototype, 'record')
      .mockImplementation(function recordSpy(this: BranchCheckpointCache) {
        order.push('write');
        setTimeout(() => order.push('io'), 0);
        return { kind: 'recorded', checkpointId: 'spy', revision: 1 };
      });
    try {
      await boot.writeDeferredCheckpoints!();
    } finally {
      record.mockRestore();
    }
    // The last write's callback runs after the drain returns.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    expect(order).toStrictEqual(
      Array.from(logs.keys()).flatMap(() => ['write', 'io']),
    );
  });

  /**
   * S1: the store's tail is not append-only - supersedeFrom moves it aside
   * and a different event takes the same sequence. A supersede between
   * listen and the drain must not leave a row that vouches for events it
   * does not hold, so the next boot never serves the superseded events.
   */
  it.each([
    ['at the same head, the next boot fails closed', false],
    ['and play moves on, the next boot recovers the live log', true],
  ])(
    'after a supersede between listen and the drain, %s',
    async (_label, movesOn) => {
      _setDefaultMatchStoreForTests(store);
      await bootstrapMultiplayerServer({ deferCheckpointWrites: true });
      const last = EVENTS[EVENTS.length - 1]!;
      await store.supersedeFrom!(MATCH_ID, last.sequence, RECORDED_AT);
      await store.appendEvent(MATCH_ID, {
        ...last,
        id: `${last.id}-rewound`,
        payload: { ...(last.payload as object), roll: 3 },
      } as IGameEvent);
      if (movesOn) {
        await store.appendEvent(MATCH_ID, {
          ...last,
          id: `${last.id}-next`,
          sequence: last.sequence + 1,
        });
      }
      expect(await writeDeferredRecoveryCheckpoints()).toStrictEqual({
        written: 1,
        failed: 0,
      });
      // The row vouches only for its own events: its digest is their chain.
      const row = rowAt(getSQLiteService().getDatabase(), MATCH_ID, HEAD)!;
      const rowEvents = (JSON.parse(row.state_json) as IGameSession).events;
      expect(row.source_tail_digest).toBe(
        chainDigests(rowEvents)[rowEvents.length - 1],
      );

      // The process dies; the next one opens the same files.
      abandoned.push(store);
      _resetDefaultMatchStore();
      resetSQLiteService();
      await openStores();
      const live = await store.getEvents(MATCH_ID, 0);
      const next = await recoverActiveMatches(store);
      if (movesOn) {
        expect(next.failed).toStrictEqual([]);
        expect(
          canonicalizeJsonV1(next.hosts.get(MATCH_ID)!.getSessionForTests()),
        ).toBe(canonicalizeJsonV1(foldMatchSession(MATCH_ID, live)));
      } else {
        // The head slot holds a row this log does not attest: fail closed,
        // as 8c8577add does for any such row.
        expect({
          failed: next.failed,
          host: next.hosts.has(MATCH_ID),
        }).toStrictEqual({ failed: [MATCH_ID], host: false });
      }
    },
  );

  /** The next process: the registry slot of a dead one is dropped, not reset. */
  async function nextProcess(): Promise<void> {
    // _reset() would close the hosts, which marks the matches closed; a
    // dead process closes nothing.
    delete (globalThis as Record<symbol, unknown>)[
      Symbol.for('mekstation.multiplayer.matchHostRegistry')
    ];
    abandoned.push(store);
    _resetDefaultMatchStore();
    resetSQLiteService();
    await openStores();
    _setDefaultMatchStoreForTests(store);
  }

  it('restart with no moves: the identical head occupant still recovers at boot', async () => {
    _setDefaultMatchStoreForTests(store);
    const first = await bootstrapMultiplayerServer({
      deferCheckpointWrites: true,
    });
    expect([first.recovered, first.failed]).toStrictEqual([1, 0]);
    expect(await first.writeDeferredCheckpoints!()).toStrictEqual({
      written: 1,
      failed: 0,
    });
    const before = rowAt(getSQLiteService().getDatabase(), MATCH_ID, HEAD);

    await nextProcess();
    const second = await bootstrapMultiplayerServer({
      deferCheckpointWrites: true,
    });
    // The head slot holds the identical claim: record's rule calls it
    // already-recorded, so the boot recovers and the write is a no-op.
    expect([second.recovered, second.failed]).toStrictEqual([1, 0]);
    expect(await second.writeDeferredCheckpoints!()).toStrictEqual({
      written: 1,
      failed: 0,
    });
    expect(
      rowAt(getSQLiteService().getDatabase(), MATCH_ID, HEAD),
    ).toStrictEqual(before);
    expect(
      canonicalizeJsonV1(
        getMatchHostRegistry().get(MATCH_ID)!.getSessionForTests(),
      ),
    ).toBe(canonicalizeJsonV1(foldMatchSession(MATCH_ID, EVENTS)));
  });

  /**
   * N4: a cache write that fails after listen (disk full, read-only, busy,
   * I/O) only costs acceleration. Two boots with the failure in place: each
   * recovers the exact fold, the write fails and is logged through the
   * logger with the match id and the reason, and no row (whole or partial)
   * exists afterwards.
   */
  it('a SQLite failure on the deferred write recovers to the fold, logs, and writes no row, boot after boot', async () => {
    const insert = jest
      .spyOn(SQLiteReplayCheckpointRepository.prototype, 'record')
      .mockImplementation(() => {
        throw Object.assign(new Error('database or disk is full'), {
          code: 'SQLITE_FULL',
        });
      });
    const warn = jest.spyOn(logger, 'warn');
    try {
      for (let boot = 0; boot < 2; boot += 1) {
        if (boot > 0) await nextProcess();
        else _setDefaultMatchStoreForTests(store);
        warn.mockClear();
        const result = await bootstrapMultiplayerServer({
          deferCheckpointWrites: true,
        });
        expect([result.recovered, result.failed]).toStrictEqual([1, 0]);
        expect(
          canonicalizeJsonV1(
            getMatchHostRegistry().get(MATCH_ID)!.getSessionForTests(),
          ),
        ).toBe(canonicalizeJsonV1(foldMatchSession(MATCH_ID, EVENTS)));
        expect(await result.writeDeferredCheckpoints!()).toStrictEqual({
          written: 0,
          failed: 1,
        });
        expect(warn).toHaveBeenCalledWith(
          `[mp-boot] checkpoint write after listen failed for ${MATCH_ID} (SQLITE_FULL: database or disk is full)`,
          expect.objectContaining({ code: 'SQLITE_FULL' }),
        );
        expect(rowCount(getSQLiteService().getDatabase(), MATCH_ID)).toBe(0);
      }
    } finally {
      warn.mockRestore();
      insert.mockRestore();
    }
  });

  /**
   * A failed write does not stop the drain: the next match's row is still
   * written. SQLite I/O (full, read-only, busy, I/O) logs at warn; any other
   * failure (invalid metadata, a session canonical JSON refuses) is a defect
   * in what recovery produced and logs at error.
   */
  it.each([
    ['SQLITE_FULL', 'database or disk is full', 'warn'],
    ['invalid-checkpoint-metadata', 'Checkpoint metadata is invalid', 'error'],
  ] as const)(
    'after a first write fails with %s, the drain logs it and still writes the next match',
    async (code, message, level) => {
      const OTHER = 'match-drain-second';
      await writeLog(store, OTHER, buildLog(OTHER));
      _setDefaultMatchStoreForTests(store);
      const boot = await bootstrapMultiplayerServer({
        deferCheckpointWrites: true,
      });
      expect([boot.recovered, boot.failed]).toStrictEqual([2, 0]);
      const insert = jest
        .spyOn(SQLiteReplayCheckpointRepository.prototype, 'record')
        .mockImplementationOnce(() => {
          throw Object.assign(new Error(message), { code });
        });
      const warn = jest.spyOn(logger, 'warn');
      const error = jest.spyOn(logger, 'error');
      const drainLogs = (spy: { mock: { calls: unknown[][] } }): unknown[][] =>
        spy.mock.calls.filter(
          ([line]) =>
            typeof line === 'string' &&
            line.startsWith('[mp-boot] checkpoint write after listen failed'),
        );
      try {
        expect(await boot.writeDeferredCheckpoints!()).toStrictEqual({
          written: 1,
          failed: 1,
        });
        const db = getSQLiteService().getDatabase();
        const counts = [MATCH_ID, OTHER].map((id) => rowCount(db, id));
        // The first queued write failed; the second still wrote its row.
        expect([...counts].sort()).toStrictEqual([0, 1]);
        const failedId = counts[0] === 0 ? MATCH_ID : OTHER;
        expect(drainLogs(level === 'warn' ? warn : error)).toStrictEqual([
          [
            `[mp-boot] checkpoint write after listen failed for ${failedId} (${code}: ${message})`,
            expect.objectContaining({ code }),
          ],
        ]);
        expect(drainLogs(level === 'warn' ? error : warn)).toStrictEqual([]);
      } finally {
        insert.mockRestore();
        warn.mockRestore();
        error.mockRestore();
      }
    },
  );

  /**
   * A lone UTF-16 surrogate (rejected by canonical JSON) never reaches a
   * checkpoint write. The store's append refuses it (appendEvent ->
   * prepareEventForSerialization), so only a row written before that guard
   * can hold it: the fixture writes the log with a raw INSERT, as a legacy
   * row. Recovery's readability gate refuses it before any checkpoint
   * work, inline and at boot, boot after boot - failed and blocked
   * (replay-failed), no host, no row.
   */
  it('a lone surrogate already in the store fails closed before listen, boot after boot', async () => {
    const LONE_MATCH = 'match-lone-row';
    const events = buildLog(LONE_MATCH).map(
      (event, index): IGameEvent =>
        index === 0
          ? ({
              ...event,
              payload: {
                ...(event.payload as object),
                units: (event.payload as { units: IGameUnit[] }).units.map(
                  (unit, i) =>
                    i === 0 ? { ...unit, name: 'Atlas \ud800' } : unit,
                ),
              },
            } as IGameEvent)
          : event,
    );
    await store.createMatch(meta(LONE_MATCH));
    await expect(store.appendEvent(LONE_MATCH, events[0]!)).rejects.toThrow(
      UnreadableStoredEventError,
    );
    const raw = new Database(path.join(dir, 'matches.db'));
    try {
      const insert = raw.prepare(
        'INSERT INTO mp_match_events (match_id, sequence, event_json) VALUES (?, ?, ?)',
      );
      for (const event of events)
        insert.run(LONE_MATCH, event.sequence, JSON.stringify(event));
      // A match that old has no signed record either.
      dropMatchRecord(raw, LONE_MATCH);
    } finally {
      raw.close();
    }
    const stored = await store.getEvents(LONE_MATCH, 0);
    expect(() => canonicalizeJsonV1(stored[0])).toThrow(/surrogate/);

    const inline = await recoverActiveMatches(store);
    expect({
      failed: inline.failed.includes(LONE_MATCH),
      blocked: inline.blocked
        .filter((b) => b.matchId === LONE_MATCH)
        .map((b) => b.reason),
      host: inline.hosts.has(LONE_MATCH),
    }).toStrictEqual({ failed: true, blocked: ['replay-failed'], host: false });

    for (let boot = 0; boot < 2; boot += 1) {
      if (boot > 0) await nextProcess();
      else _setDefaultMatchStoreForTests(store);
      const result = await bootstrapMultiplayerServer({
        deferCheckpointWrites: true,
      });
      // MATCH_ID recovers; the surrogate match fails before any host.
      expect([result.recovered, result.failed]).toStrictEqual([1, 1]);
      expect(getMatchHostRegistry().get(LONE_MATCH)).toBeNull();
      await result.writeDeferredCheckpoints!();
      expect(rowCount(getSQLiteService().getDatabase(), LONE_MATCH)).toBe(0);
    }
  });

  it.each([
    ['with no earlier checkpoint', false],
    ['with an earlier checkpoint', true],
  ])(
    'recovers identically after dying between listen and the write, %s',
    async (_label, earlier) => {
      const logs = await seedBootMatches();
      if (earlier) {
        for (const [matchId, events] of Array.from(logs)) {
          const revision = headOf(events) - 2;
          await recordAt(
            store,
            matchId,
            revision,
            foldMatchSession(matchId, prefixTo(events, revision)),
          );
        }
      }
      _setDefaultMatchStoreForTests(store);
      await bootstrapMultiplayerServer({ deferCheckpointWrites: true });
      // A committed move after listen, then the process dies before the
      // queued writes run.
      const late = EVENTS[EVENTS.length - 1]!;
      await store.appendEvent(MATCH_ID, {
        ...late,
        id: `${late.id}-after-listen`,
        sequence: late.sequence + 1,
      });
      // A dead process closes nothing: its hosts are not shut down (that
      // would mark the matches closed) and its queued writes never run.
      // Abandon them and open the same files fresh, as the next process.
      abandoned.push(store);
      _resetDefaultMatchStore();
      resetSQLiteService();

      // Next process.
      await openStores();
      const db = getSQLiteService().getDatabase();
      for (const matchId of Array.from(logs.keys())) {
        expect(rowCount(db, matchId)).toBe(earlier ? 1 : 0);
      }
      const expected = new Map<string, string>();
      for (const matchId of Array.from(logs.keys())) {
        const live = await store.getEvents(matchId, 0);
        expected.set(
          matchId,
          canonicalizeJsonV1(
            await referenceRecover(store, matchId, headOf(live)),
          ),
        );
        // And the normal recovery of that log: a full fold.
        expect(expected.get(matchId)).toBe(
          canonicalizeJsonV1(foldMatchSession(matchId, live)),
        );
      }
      const result = await recoverActiveMatches(store);
      expect({ failed: result.failed, blocked: result.blocked }).toStrictEqual({
        failed: [],
        blocked: [],
      });
      for (const matchId of Array.from(logs.keys())) {
        expect(
          canonicalizeJsonV1(result.hosts.get(matchId)!.getSessionForTests()),
        ).toBe(expected.get(matchId));
      }
    },
  );
});
