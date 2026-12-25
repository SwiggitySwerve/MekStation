/**
 * Live-path branch admission (umbrella 14.2). DurableMatchStore + temp
 * SQLiteService so the branch port is present. Predicted red on shipped
 * handleIntent: AdvancePhase commits; RewindRequest is unknown-kind.
 */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  _branchCreationSeamForTests,
  EVENT_HISTORY_GENESIS_DIGEST,
} from '@/lib/events/journal/EventHistoryBranchContract';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import {
  hasHistoryBranchStore,
  isHistoryBranchStoreReady,
} from '@/lib/events/storeCapabilityPorts';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import { InMemoryMatchStore } from '@/lib/multiplayer/server/InMemoryMatchStore';
import { MATCH_INTENT_KINDS } from '@/lib/multiplayer/server/matchIntentKinds';
import { ServerMatchHost } from '@/lib/multiplayer/server/ServerMatchHost';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IGameUnit } from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  ErrorCodeSchema,
  nowIso,
  type IIntent,
} from '@/types/multiplayer/Protocol';

import { INTENT_REFUSAL_REASONS } from '../intentRefusal';
import { LIVE_BRANCH_ADMISSION_PHRASING } from '../ServerMatchHostBranchAdmission';

const AT = '2026-09-02T00:00:00.000Z';
describe('ServerMatchHost live branch admission', () => {
  let dir: string;
  let db: Database.Database;
  let store: DurableMatchStore;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'branch-admit-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'history.db') }).initialize();
    db = getSQLiteService().getDatabase();
    store = new DurableMatchStore({ path: ':memory:' });
  });

  afterEach(async () => {
    store.close();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function branches(): SQLiteEventHistoryBranchStore {
    return new SQLiteEventHistoryBranchStore(db, _branchCreationSeamForTests());
  }

  function seedStream(matchId: string): void {
    db.prepare(
      `INSERT INTO event_journal_stream_heads
         (stream_type, stream_id, branch_id, stream_revision, event_digest)
       VALUES ('match', ?, 'root', 3, ?)`,
    ).run(matchId, 'd'.repeat(64));
    branches().backfillGenesisBranches();
  }

  function activateReplacement(matchId: string): void {
    const stream = { streamType: 'match' as const, streamId: matchId };
    const subject = branches();
    subject.createBranch({
      ...stream,
      branchId: 'candidate-1',
      parentBranchId: 'root',
      ancestorDepth: 1,
      baseRevision: 2,
      baseEventId: 'root#2',
      baseDigest: 'b'.repeat(64),
      status: 'building',
      createdBy: 'gm-1',
      reason: 'authorized rewind',
      createdAt: AT,
    });
    subject.transitionBranchStatus(stream, 'root', 'superseded');
    subject.transitionBranchStatus(stream, 'candidate-1', 'effective');
    db.prepare(
      `UPDATE event_history_effective_heads
         SET branch_id = 'candidate-1', effective_generation = 2
       WHERE stream_id = ?`,
    ).run(matchId);
  }

  function meta(matchId: string): IMatchMeta {
    const now = new Date().toISOString();
    return {
      matchId,
      hostPlayerId: 'pid_host',
      playerIds: ['pid_host', 'pid_opp'],
      sideAssignments: [
        { playerId: 'pid_host', side: 'player' },
        { playerId: 'pid_opp', side: 'opponent' },
      ],
      status: 'active',
      createdAt: now,
      updatedAt: now,
      config: { mapRadius: 4, turnLimit: 5 },
      layout: '1v1',
      seats: defaultSeats('1v1').map((seat) =>
        seat.slotId === 'alpha-1' || seat.slotId === 'bravo-1'
          ? {
              ...seat,
              occupant: {
                playerId: seat.slotId === 'alpha-1' ? 'pid_host' : 'pid_opp',
                displayName: seat.slotId === 'alpha-1' ? 'Host' : 'Opp',
              },
              ready: true,
            }
          : seat,
      ),
    };
  }

  async function makeHost(
    matchId: string,
    matchStore: IMatchStore = store,
  ): Promise<ServerMatchHost> {
    await matchStore.createMatch(meta(matchId));
    const host = ServerMatchHost.create(matchId, matchStore, {
      mapRadius: 4,
      turnLimit: 5,
      random: new SeededRandom(1),
      grid: createMinimalGrid(4),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [] as readonly IGameUnit[],
    });
    await Promise.resolve();
    await Promise.resolve();
    return host;
  }

  function envelope(
    matchId: string,
    playerId: string,
    intent: IIntent['intent'],
    intentId: string,
  ): IIntent {
    return {
      kind: 'Intent',
      matchId,
      ts: nowIso(),
      playerId,
      intent,
      intentId,
    };
  }

  function errorOf(
    frames: readonly { kind: string; code?: string }[],
    code: string,
  ) {
    return frames.find(
      (frame) => frame.kind === 'Error' && frame.code === code,
    );
  }

  function journalCount(): number {
    return (
      db.prepare('SELECT COUNT(*) AS n FROM event_journal_events').get() as {
        n: number;
      }
    ).n;
  }

  it('LAW-40 tripwires name every live-path refusal and RewindRequest', () => {
    expect(Object.keys(LIVE_BRANCH_ADMISSION_PHRASING)).toHaveLength(3);
    expect(ErrorCodeSchema.options).toEqual(
      expect.arrayContaining(['STALE_BRANCH', 'GM_ONLY', 'MATCH_QUARANTINED']),
    );
    expect(MATCH_INTENT_KINDS.RewindRequest.route).toBe('rewind');
  });

  it('player intent on a non-effective branch refused STALE_BRANCH with head + resync', async () => {
    const matchId = 'stale-other-branch';
    seedStream(matchId);
    activateReplacement(matchId);
    const host = await makeHost(matchId);
    const before = (await store.getEvents(matchId)).length;
    const frames = await host.handleIntent(
      envelope(matchId, 'pid_opp', { kind: 'AdvancePhase' }, 'stale-1'),
    );
    expect(errorOf(frames, 'STALE_BRANCH')).toMatchObject({
      code: 'STALE_BRANCH',
      recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
      conflictHead: { branchId: 'candidate-1' },
    });
    expect((await store.getEvents(matchId)).length).toBe(before);
  });

  it('a host rebuilt onto the activated branch admits live intents on it', async () => {
    const matchId = 'served-activated';
    seedStream(matchId);
    activateReplacement(matchId);
    const host = await makeHost(matchId);
    // Same writer rebuildFromActivatedBranch uses after replaceSession.
    // This suite has no journal materialization for a full rebuild.
    host.adoptServedBranch('candidate-1');
    const before = (await store.getEvents(matchId)).length;
    const frames = await host.handleIntent(
      envelope(matchId, 'pid_opp', { kind: 'AdvancePhase' }, 'served-1'),
    );
    expect(errorOf(frames, 'STALE_BRANCH')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(before);
  });

  it('a persisted head naming a superseded branch is MATCH_QUARANTINED, appends nothing, and the host survives', async () => {
    const matchId = 'head-names-superseded';
    seedStream(matchId);
    // Raw rows on purpose: activation supersedes the prior branch and
    // installs the replacement head in ONE transaction (event-store
    // delta, "Branch Activation Is Verified, Compare-and-Swap, and
    // Atomic"), so a head left naming a superseded branch is corruption.
    db.prepare(
      `UPDATE event_history_branches SET status = 'superseded'
        WHERE stream_type = 'match' AND stream_id = ? AND branch_id = 'root'`,
    ).run(matchId);
    const stranded = db
      .prepare(
        `SELECT branch_id AS branchId FROM event_history_effective_heads
          WHERE stream_type = 'match' AND stream_id = ?`,
      )
      .get(matchId) as { branchId: string };
    expect(stranded.branchId).toBe('root');

    const host = await makeHost(matchId);
    const before = (await store.getEvents(matchId)).length;
    const journalBefore = journalCount();
    const frames = await host.handleIntent(
      envelope(matchId, 'pid_opp', { kind: 'AdvancePhase' }, 'corrupt-1'),
    );
    const refusal = errorOf(frames, 'MATCH_QUARANTINED');
    expect(refusal).toMatchObject({
      code: 'MATCH_QUARANTINED',
      reason: INTENT_REFUSAL_REASONS.MATCH_QUARANTINED,
    });
    // No head can be trusted, so none is named: a conflictHead here
    // would invite a resync onto the corrupt row.
    expect(refusal).not.toHaveProperty('conflictHead');
    expect(refusal).not.toHaveProperty('recoveryAction');
    expect(errorOf(frames, 'STALE_BRANCH')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBe(before);
    expect(journalCount()).toBe(journalBefore);

    // The refusal is a frame, not a crash: the host is still alive and
    // answers the next intent the same way instead of throwing out of
    // handleIntent and killing the match.
    const again = await host.handleIntent(
      envelope(matchId, 'pid_opp', { kind: 'AdvancePhase' }, 'corrupt-2'),
    );
    expect(errorOf(again, 'MATCH_QUARANTINED')).toMatchObject({
      code: 'MATCH_QUARANTINED',
      reason: INTENT_REFUSAL_REASONS.MATCH_QUARANTINED,
    });
    expect((await store.getEvents(matchId)).length).toBe(before);
    expect(journalCount()).toBe(journalBefore);
  });

  it("a targetRevision-bearing intent from a player refused GM_ONLY while the host's passes admission (and is then handled as today)", async () => {
    const matchId = 'cut-gm-only';
    seedStream(matchId);
    const host = await makeHost(matchId);
    const cut = { kind: 'AdvancePhase' as const, targetRevision: 2 };
    const before = (await store.getEvents(matchId)).length;
    const player = await host.handleIntent(
      envelope(matchId, 'pid_opp', cut as IIntent['intent'], 'cut-p'),
    );
    expect(errorOf(player, 'GM_ONLY')).toMatchObject({
      code: 'GM_ONLY',
      reason: 'gm-role-required',
    });
    expect((await store.getEvents(matchId)).length).toBe(before);
    const fromHost = await host.handleIntent(
      envelope(matchId, 'pid_host', cut as IIntent['intent'], 'cut-h'),
    );
    expect(errorOf(fromHost, 'GM_ONLY')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(before);
  });

  it("the player's RewindRequest is accepted-for-gm-review and derives no event (journal census)", async () => {
    const matchId = 'rewind-request';
    seedStream(matchId);
    const host = await makeHost(matchId);
    const matchBefore = (await store.getEvents(matchId)).length;
    const journalBefore = journalCount();
    const frames = await host.handleIntent(
      envelope(
        matchId,
        'pid_opp',
        {
          kind: 'RewindRequest',
          targetRevision: 2,
          reason: 'please rewind to the last clean turn',
        },
        'req-1',
      ),
    );
    expect(errorOf(frames, 'INVALID_INTENT')).toMatchObject({
      reason: 'That order is not possible now.',
    });
    expect((await store.getEvents(matchId)).length).toBe(matchBefore);
    expect(journalCount()).toBe(journalBefore);
  });

  it('with an in-memory store that lacks the branch port every refusal is inert (pin the no-op)', async () => {
    const matchId = 'noop-memory';
    // DurableMatchStore always binds the branch port via
    // bindDurableCapabilityPorts. InMemoryMatchStore also inherits
    // IEventHistoryBranchPort, so the inert pin cannot use either class
    // as-is. This facade copies only IMatchStore methods — the six
    // branch members stay absent, which is what hasHistoryBranchStore
    // checks.
    const inner = new InMemoryMatchStore({
      quiet: true,
      branchCreationSeam: _branchCreationSeamForTests(),
    });
    inner.createBranch({
      streamType: 'match',
      streamId: matchId,
      branchId: 'candidate-1',
      parentBranchId: null,
      ancestorDepth: 0,
      baseRevision: 0,
      baseEventId: null,
      baseDigest: EVENT_HISTORY_GENESIS_DIGEST,
      status: 'effective',
      createdBy: 'gm-1',
      reason: 'replacement',
      createdAt: AT,
    });
    const stripped: IMatchStore = {
      createMatch: (row) => inner.createMatch(row),
      appendEvent: (id, event) => inner.appendEvent(id, event),
      getEvents: (id, from) => inner.getEvents(id, from),
      getMatchMeta: (id) => inner.getMatchMeta(id),
      getMatchByRoomCode: (code) => inner.getMatchByRoomCode(code),
      updateMatchMeta: (id, patch) => inner.updateMatchMeta(id, patch),
      updateMatchMetaIf: (id, guard, patch) =>
        inner.updateMatchMetaIf(id, guard, patch),
      closeMatch: (id) => inner.closeMatch(id),
      listMatches: (filter) => inner.listMatches(filter),
    };
    expect(hasHistoryBranchStore(stripped)).toBe(false);
    const host = await makeHost(matchId, stripped);
    const frames = await host.handleIntent(
      envelope(matchId, 'pid_opp', { kind: 'AdvancePhase' }, 'noop-1'),
    );
    expect(errorOf(frames, 'STALE_BRANCH')).toBeUndefined();
    expect((await stripped.getEvents(matchId)).length).toBeGreaterThan(0);
  });

  it('a durable store without an initialized campaign database is inert (no throw, no refusal)', async () => {
    // Predicted red before the readiness probe: handleIntent opened
    // the campaign singleton from readEffectiveHead and threw
    // "Database not initialized. Call initialize() first."
    resetSQLiteService();
    const isolated = new DurableMatchStore({ path: ':memory:' });
    try {
      expect(hasHistoryBranchStore(isolated)).toBe(true);
      expect(isHistoryBranchStoreReady(isolated)).toBe(false);
      const matchId = 'inert-uninitialized-db';
      const host = await makeHost(matchId, isolated);
      const frames = await host.handleIntent(
        envelope(matchId, 'pid_opp', { kind: 'AdvancePhase' }, 'inert-db-1'),
      );
      expect(errorOf(frames, 'STALE_BRANCH')).toBeUndefined();
      expect((await isolated.getEvents(matchId)).length).toBeGreaterThan(0);
    } finally {
      isolated.close();
    }
  });
});
