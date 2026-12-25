/**
 * S2 of `adopt-combat-journal-cutover-and-gm-rewind` (task 1.2): the
 * live branch admission consult answered against a REAL journal head.
 *
 * The pre-existing 14.2 suite builds its head with raw SQL, so it
 * proves the consult's logic and nothing about where a head comes
 * from. This file closes the S1-to-S2 join: the create path seeds the
 * match's opening events through S1's commit-path mirror, which
 * installs the journal head and the genesis / effective-head rows, and
 * the four shapes are then driven through `handleIntent` against THAT
 * head.
 *
 * Two temp-file SQLite databases opened the way production opens them
 * (match file + campaign file), and one row restarts both so a head
 * that lived only in an open handle cannot pass.
 *
 * Branch fixtures explicitly select shadow mode; the production constant
 * is never touched. The last row alone clears the override and pins the
 * shipped default. That default-bound row is retained for the cutover.
 */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { createMinimalGrid } from '@/engine/GameEngine.helpers';
import {
  _branchCreationSeamForTests,
  type IEventHistoryEffectiveHead,
} from '@/lib/events/journal/EventHistoryBranchContract';
import { EXPECTED_HEAD_RESYNC_ACTION } from '@/lib/events/journal/EventHistoryExpectedHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { INTENT_REFUSAL_REASONS } from '@/lib/multiplayer/server/intentRefusal';
import {
  _resetProcessShadowStatsForTests,
  _setCombatJournalAuthorityModeForTests,
  COMBAT_JOURNAL_AUTHORITY_MODE,
  getCombatJournalAuthorityMode,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import { LIVE_BRANCH_ADMISSION_PHRASING } from '@/lib/multiplayer/server/ServerMatchHostBranchAdmission';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { type IGameUnit } from '@/types/gameplay/GameSessionInterfaces';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { nowIso, type IIntent } from '@/types/multiplayer/Protocol';

import { DurableMatchStore } from '../DurableMatchStore';
import { recoverServerInteractiveSession } from '../matchUnitBootstrap';
import { ServerMatchHost } from '../ServerMatchHost';
import { createPersistedHost } from './matchHostPersistence.test-helpers';

const AT = '2026-09-15T00:00:00.000Z';
const CANDIDATE = 'candidate-1';

let dir = '';
let matchDbPath = '';
let db: Database.Database;
let store: DurableMatchStore;

function streamOf(matchId: string) {
  return { streamType: 'match' as const, streamId: matchId };
}

function openCampaign(): void {
  getSQLiteService({ path: path.join(dir, 'mekstation.db') }).initialize();
  db = getSQLiteService().getDatabase();
}

function openStore(): DurableMatchStore {
  return new DurableMatchStore({
    path: matchDbPath,
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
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

/** Build a host over the current store; the match row may already exist. */
async function openHost(matchId: string): Promise<ServerMatchHost> {
  return createPersistedHost(() =>
    ServerMatchHost.create(matchId, store, {
      mapRadius: 4,
      turnLimit: 5,
      random: new SeededRandom(1),
      grid: createMinimalGrid(4),
      playerUnits: [],
      opponentUnits: [],
      gameUnits: [] as readonly IGameUnit[],
    }),
  );
}

/**
 * Create the match and open a host; the head is the one the create path
 * installs. `ServerMatchHost.create` stores its opening events and then
 * seeds them through `seedJournalFromInitialEvents`, which is S1's
 * commit-path mirror (S7-a), so the mirror, not this test, installs the
 * journal head and the genesis / effective-head rows. A foreign event
 * planted at sequence 0 first would now refuse the host's own opening
 * save, and a host whose opening is refused never serves.
 */
async function makeSeededMatch(matchId: string): Promise<{
  readonly host: ServerMatchHost;
  readonly head: IEventHistoryEffectiveHead;
}> {
  await store.createMatch(meta(matchId));
  const host = await openHost(matchId);
  const opening = (await store.getEvents(matchId)).length;
  expect(opening).toBeGreaterThan(0);
  expect(journalCount(matchId)).toBe(opening);
  const head = store.readEffectiveHead(streamOf(matchId));
  expect(head).not.toBeNull();
  return { host, head: head! };
}

function envelope(
  matchId: string,
  playerId: string,
  intent: IIntent['intent'],
  intentId: string,
): IIntent {
  return { kind: 'Intent', matchId, ts: nowIso(), playerId, intent, intentId };
}

function advance(matchId: string, intentId: string, playerId = 'pid_opp') {
  return envelope(matchId, playerId, { kind: 'AdvancePhase' }, intentId);
}

function errorOf(
  frames: readonly { kind: string; code?: string }[],
  code: string,
) {
  return frames.find((frame) => frame.kind === 'Error' && frame.code === code);
}

function journalCount(matchId: string): number {
  return (
    db
      .prepare(
        `SELECT COUNT(*) AS n FROM event_journal_events
          WHERE stream_type = 'match' AND stream_id = ?`,
      )
      .get(matchId) as { n: number }
  ).n;
}

/**
 * Model a completed rewind activation on top of the mirror's head. The
 * branch port exposes no activation call (the compare-and-swap lives in
 * the branch-activation seam, not in this store), so the head row moves
 * directly — the same writer the shipped 14.2 suite uses. What is NOT
 * hand-built is the head being moved: the mirror installed it.
 */
function activateReplacement(matchId: string, genesisBranchId: string): void {
  const stream = streamOf(matchId);
  const branches = new SQLiteEventHistoryBranchStore(
    db,
    _branchCreationSeamForTests(),
  );
  branches.createBranch({
    ...stream,
    branchId: CANDIDATE,
    parentBranchId: genesisBranchId,
    ancestorDepth: 1,
    baseRevision: 1,
    baseEventId: `${genesisBranchId}#1`,
    baseDigest: 'b'.repeat(64),
    status: 'building',
    createdBy: 'gm-1',
    reason: 'authorized rewind',
    createdAt: AT,
  });
  branches.transitionBranchStatus(stream, genesisBranchId, 'superseded');
  branches.transitionBranchStatus(stream, CANDIDATE, 'effective');
  db.prepare(
    `UPDATE event_history_effective_heads
        SET branch_id = ?, effective_generation = 2
      WHERE stream_type = 'match' AND stream_id = ?`,
  ).run(CANDIDATE, matchId);
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'journal-head-admit-'));
  matchDbPath = path.join(dir, 'multiplayer-matches.db');
  resetSQLiteService();
  openCampaign();
  _resetProcessShadowStatsForTests();
  _setCombatJournalAuthorityModeForTests('shadow');
  store = openStore();
});

afterEach(async () => {
  _setCombatJournalAuthorityModeForTests(null);
  _resetProcessShadowStatsForTests();
  store.close();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('live branch admission against a mirror-installed journal head', () => {
  it('the mirrored head is the live-path identity and admits legal intents', async () => {
    const matchId = 'join-live-path';
    const { host, head } = await makeSeededMatch(matchId);

    // The consult's live-path test is what this branchId has to satisfy;
    // asserting it here is what makes the refusal rows below meaningful
    // (a head off the live path would refuse everything).
    expect(head.effectiveGeneration).toBe(1);
    const before = (await store.getEvents(matchId)).length;
    const frames = await host.handleIntent(advance(matchId, 'legal-1'));
    expect(errorOf(frames, 'STALE_BRANCH')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(before);
  });

  it('shape 1: an intent off the live-path identity is STALE_BRANCH on the mirrored head, appends nothing, and the host resumes once rebuilt', async () => {
    const matchId = 'shape-stale';
    const { host, head } = await makeSeededMatch(matchId);
    activateReplacement(matchId, head.branchId);

    const before = (await store.getEvents(matchId)).length;
    const journalBefore = journalCount(matchId);
    const frames = await host.handleIntent(advance(matchId, 'stale-1'));

    expect(errorOf(frames, 'STALE_BRANCH')).toMatchObject({
      code: 'STALE_BRANCH',
      reason: LIVE_BRANCH_ADMISSION_PHRASING.STALE_BRANCH,
      recoveryAction: EXPECTED_HEAD_RESYNC_ACTION,
      conflictHead: { branchId: CANDIDATE, revision: before },
    });
    expect((await store.getEvents(matchId)).length).toBe(before);
    expect(journalCount(matchId)).toBe(journalBefore);

    // Alive, not poisoned: the refusal is a frame, and a host rebuilt
    // onto the activated branch is admitted again.
    host.adoptServedBranch(CANDIDATE);
    const after = await host.handleIntent(advance(matchId, 'stale-2'));
    expect(errorOf(after, 'STALE_BRANCH')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(before);
  });

  it('shape 2: a mirrored head left naming a non-effective branch is MATCH_QUARANTINED with no head to resync to', async () => {
    const matchId = 'shape-quarantine';
    const { host, head } = await makeSeededMatch(matchId);
    // Activation supersedes the prior branch and installs the
    // replacement head in ONE transaction, so this pair — branch
    // superseded, head still naming it — is state no activation can
    // produce. It is persisted corruption, not staleness.
    //
    // BOTH intent-path consults read this head, and History B guarded
    // both: measured on this branch, disabling either one alone leaves
    // this row green, and only disabling both turns it red. That is the
    // intended shape — the rebuild consult runs first, so it is where
    // the throw actually surfaces (History B's red stack), and the
    // branch consult's own guard is the backstop.
    new SQLiteEventHistoryBranchStore(db).transitionBranchStatus(
      streamOf(matchId),
      head.branchId,
      'superseded',
    );

    const before = (await store.getEvents(matchId)).length;
    const journalBefore = journalCount(matchId);
    const frames = await host.handleIntent(advance(matchId, 'corrupt-1'));

    const refusal = errorOf(frames, 'MATCH_QUARANTINED');
    expect(refusal).toMatchObject({
      code: 'MATCH_QUARANTINED',
      reason: INTENT_REFUSAL_REASONS.MATCH_QUARANTINED,
    });
    expect(refusal).not.toHaveProperty('conflictHead');
    expect(refusal).not.toHaveProperty('recoveryAction');
    expect(errorOf(frames, 'STALE_BRANCH')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBe(before);
    expect(journalCount(matchId)).toBe(journalBefore);

    // Still answering, still refusing — a throw here would kill the match.
    const again = await host.handleIntent(advance(matchId, 'corrupt-2'));
    expect(errorOf(again, 'MATCH_QUARANTINED')).toMatchObject({
      reason: INTENT_REFUSAL_REASONS.MATCH_QUARANTINED,
    });
    expect((await store.getEvents(matchId)).length).toBe(before);
    expect(journalCount(matchId)).toBe(journalBefore);
  });

  it("shape 3: a targetRevision-bearing intent from a player is GM_ONLY while the host's own passes admission", async () => {
    const matchId = 'shape-gm-only';
    const { host } = await makeSeededMatch(matchId);
    const cut = { kind: 'AdvancePhase' as const, targetRevision: 1 };

    const before = (await store.getEvents(matchId)).length;
    const journalBefore = journalCount(matchId);
    const player = await host.handleIntent(
      envelope(matchId, 'pid_opp', cut as IIntent['intent'], 'cut-p'),
    );

    expect(errorOf(player, 'GM_ONLY')).toMatchObject({
      code: 'GM_ONLY',
      reason: LIVE_BRANCH_ADMISSION_PHRASING.GM_ONLY,
    });
    expect(errorOf(player, 'GM_ONLY')).not.toHaveProperty('conflictHead');
    expect((await store.getEvents(matchId)).length).toBe(before);
    expect(journalCount(matchId)).toBe(journalBefore);

    const fromHost = await host.handleIntent(
      envelope(matchId, 'pid_host', cut as IIntent['intent'], 'cut-h'),
    );
    expect(errorOf(fromHost, 'GM_ONLY')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(before);
  });

  it('shape 4: a RewindRequest is accepted-for-gm-review, derives no event, and the next legal intent still commits', async () => {
    const matchId = 'shape-rewind-request';
    const { host } = await makeSeededMatch(matchId);

    const before = (await store.getEvents(matchId)).length;
    const journalBefore = journalCount(matchId);
    const frames = await host.handleIntent(
      envelope(
        matchId,
        'pid_opp',
        {
          kind: 'RewindRequest',
          targetRevision: 1,
          reason: 'please rewind to the last clean turn',
        },
        'req-1',
      ),
    );

    expect(errorOf(frames, 'INVALID_INTENT')).toMatchObject({
      reason: 'That order is not possible now.',
    });
    expect((await store.getEvents(matchId)).length).toBe(before);
    expect(journalCount(matchId)).toBe(journalBefore);

    const legal = await host.handleIntent(advance(matchId, 'after-req'));
    expect(errorOf(legal, 'INVALID_INTENT')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(before);
  });

  it('the head outlives the process: a cold reopen still refuses the stale shape', async () => {
    const matchId = 'cold-reopen';
    const { host: first, head } = await makeSeededMatch(matchId);
    activateReplacement(matchId, head.branchId);
    const session = first.getSessionForTests();

    // Both files closed and reopened from disk. A head living only in
    // an open handle would answer null here and admit the intent. The
    // log already holds the opening, so the reopened host is a
    // recovered one (it does not re-persist), on the original live path.
    store.close();
    resetSQLiteService();
    openCampaign();
    store = openStore();
    const host = new ServerMatchHost(
      matchId,
      store,
      await recoverServerInteractiveSession(session),
      undefined,
      { recovered: true, rollbackReader: { kind: 'legacy-compatible' } },
    );

    expect(store.readEffectiveHead(streamOf(matchId))?.branchId).toBe(
      CANDIDATE,
    );
    const before = (await store.getEvents(matchId)).length;
    const frames = await host.handleIntent(advance(matchId, 'reopen-1'));

    expect(errorOf(frames, 'STALE_BRANCH')).toMatchObject({
      code: 'STALE_BRANCH',
      conflictHead: { branchId: CANDIDATE },
    });
    expect((await store.getEvents(matchId)).length).toBe(before);
  });
});

describe('the shipped cutover mode', () => {
  it('journals the battle, installs its head, and commits every intent', async () => {
    // CLEARING the override rather than naming 'enabled' is the point: the
    // row runs on COMBAT_JOURNAL_AUTHORITY_MODE itself, and its VALUE is
    // pinned. The create path stores the opening and seeds it into the
    // journal before the host serves, so a head is installed.
    _setCombatJournalAuthorityModeForTests(null);
    expect(getCombatJournalAuthorityMode()).toBe('enabled');
    expect(COMBAT_JOURNAL_AUTHORITY_MODE).toBe('enabled');
    const matchId = 'mode-shipped';
    await store.createMatch(meta(matchId));
    const host = await openHost(matchId);

    const frames = await host.handleIntent(advance(matchId, 'shipped-1'));

    expect(store.readEffectiveHead(streamOf(matchId))?.branchId).toBeDefined();
    expect(journalCount(matchId)).toBeGreaterThan(0);
    expect(errorOf(frames, 'STALE_BRANCH')).toBeUndefined();
    expect(errorOf(frames, 'MATCH_QUARANTINED')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(0);
  });

  it('with the journal off (a battle begun before it) installs no head and every intent commits', async () => {
    _setCombatJournalAuthorityModeForTests('off');
    const matchId = 'mode-off';
    await store.createMatch(meta(matchId));
    const host = await openHost(matchId);

    const frames = await host.handleIntent(advance(matchId, 'off-1'));

    expect(store.readEffectiveHead(streamOf(matchId))).toBeNull();
    expect(journalCount(matchId)).toBe(0);
    expect(errorOf(frames, 'STALE_BRANCH')).toBeUndefined();
    expect(errorOf(frames, 'MATCH_QUARANTINED')).toBeUndefined();
    expect((await store.getEvents(matchId)).length).toBeGreaterThan(0);
  });
});
