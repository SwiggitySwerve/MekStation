/**
 * Restart recovery follows the mirrored journal head and nothing else; an
 * unreadable head reads as no head
 * (matchMarkerRetirementRecovery.sqlite.test.ts).
 *
 * Real temp-file SQLite databases, because a closed capability database does
 * not exist in a fake.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchJournalAuthorityStarted } from '@/lib/multiplayer/server/matchJournalAuthority';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import {
  MATCH_BASELINE_BRANCH_ID,
  MATCH_BASELINE_FIRST_GENERATION,
} from '@/lib/multiplayer/server/matchAuthorityBaseline';
import {
  _resetJournalMirrorFailuresForTests,
  _setCombatJournalAuthorityModeForTests,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';

import { DurableMatchStore } from '../DurableMatchStore';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import {
  selectRecoveredMatchRollbackReader,
  ServerMatchHost,
} from '../ServerMatchHost';
import { digestCommandPostState } from '../ServerMatchHostDecision';
import { openingEvents, sessionFrom } from './recoveryOpening.test-helpers';

const MATCH_ID = 'match-recovery-started-head';
const AT = '2026-09-15T00:00:00.000Z';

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

/** The one-time fact the OLD (still-off) task-2.3/2.4 path writes. */
function startedMarker(
  lastRevision: number,
  branchId: string = MATCH_BASELINE_BRANCH_ID,
): IMatchJournalAuthorityStarted {
  return {
    matchId: MATCH_ID,
    commandId: 'cmd-1',
    firstRevision: lastRevision - 1,
    lastRevision,
    head: {
      streamType: 'match',
      streamId: MATCH_ID,
      branchId,
      revision: lastRevision,
      digest: 'd'.repeat(64),
      effectiveGeneration: MATCH_BASELINE_FIRST_GENERATION,
    },
    committedAt: AT,
  };
}

let dir = '';
let matchDbPath = '';
let store: DurableMatchStore;

function openCampaign(): void {
  getSQLiteService({ path: path.join(dir, 'mekstation.db') }).initialize();
}

function openStore(): DurableMatchStore {
  return new DurableMatchStore({
    path: matchDbPath,
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
}

/** Rebuild the recovery session exactly as `MatchRecovery` does. */
async function recoverySession(): Promise<InteractiveSession> {
  return sessionFrom(MATCH_ID, await store.getEvents(MATCH_ID));
}

/**
 * Commits the first batch, which alone installs a head, so the opening events
 * ride in it. Its post-state digest is what the refold must agree with.
 */
async function commitFirstBatch(
  started?: IMatchJournalAuthorityStarted,
): Promise<void> {
  const events = await openingEvents(meta());
  const projected = sessionFrom(MATCH_ID, events);
  const result = await store.appendCommandBatch!(MATCH_ID, {
    commandId: 'cmd-1',
    actorId: 'p1',
    expectedRevision: events[0].sequence,
    events,
    expectedPostStateDigest: digestCommandPostState(projected.getSession()),
    ...(started ? { journalAuthorityStarted: started } : {}),
  });
  expect(result.kind).toBe('committed');
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'recovery-started-head-'));
  matchDbPath = path.join(dir, 'multiplayer-matches.db');
  resetSQLiteService();
  openCampaign();
  _resetJournalMirrorFailuresForTests();
  _setCombatJournalAuthorityModeForTests('off');
  store = openStore();
  await store.createMatch(meta());
});

afterEach(async () => {
  _setCombatJournalAuthorityModeForTests(null);
  _resetJournalMirrorFailuresForTests();
  store.close();
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('recovered rollback reader selected from the mirrored journal head', () => {
  it('still selects the legacy reader when the head is unreadable and nothing claims the match started', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    await commitFirstBatch();
    const session = await recoverySession();
    store.close();
    resetSQLiteService();
    store = new DurableMatchStore({ path: matchDbPath });
    expect(store.isCapabilityDbAvailable()).toBe(false);
    expect(await store.getJournalAuthorityStarted(MATCH_ID)).toBeNull();

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    // Deliberate concession, not an oversight: refusing here would
    // block every legacy match in a process that never opened the
    // campaign database.
    expect(decision).toEqual({ kind: 'legacy-compatible' });
  });

  it('still selects the legacy reader for a match the mirror never started', async () => {
    await commitFirstBatch();
    const session = await recoverySession();

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    expect(decision).toEqual({ kind: 'legacy-compatible' });
  });

  it('follows the head, not the marker, when a head exists and the marker disagrees', async () => {
    // The discriminating row. Both signals are present and they name
    // different branches; only a decision that reads the mirrored head
    // can come back with 'main'.
    _setCombatJournalAuthorityModeForTests('enabled');
    await commitFirstBatch(startedMarker(1, 'stale-marker-branch'));
    const session = await recoverySession();

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    expect(
      (await store.getJournalAuthorityStarted(MATCH_ID))?.head.branchId,
    ).toBe('stale-marker-branch');
    expect(decision).toEqual(
      expect.objectContaining({
        kind: 'journal-compatible',
        head: expect.objectContaining({ branchId: MATCH_BASELINE_BRANCH_ID }),
      }),
    );
  });

  it('refuses typed on a corrupt head instead of falling back to legacy', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    await commitFirstBatch();
    const session = await recoverySession();
    // A head naming a non-effective branch is persisted corruption, not
    // "never started"; History B refuses this shape MATCH_QUARANTINED.
    getSQLiteService()
      .getDatabase()
      .prepare(
        `UPDATE event_history_branches SET status = 'superseded'
          WHERE stream_type = 'match' AND stream_id = ?`,
      )
      .run(MATCH_ID);

    const decision = await selectRecoveredMatchRollbackReader(
      MATCH_ID,
      store,
      session,
    );

    expect(decision.kind).not.toBe('legacy-compatible');
    expect(decision).toEqual(
      expect.objectContaining({
        kind: 'blocked',
        reason: 'recovery-fact-read-failed',
      }),
    );
  });
});
