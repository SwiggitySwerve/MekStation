/**
 * `started` is derived from the stored journal head and must survive a cold
 * reopen.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchCommandBatch } from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type { IMatchJournalAuthorityStarted } from '@/lib/multiplayer/server/matchJournalAuthority';

import { EventHistoryBranchError } from '@/lib/events/journal/EventHistoryBranchContract';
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
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import { DurableMatchStore } from '../DurableMatchStore';
import { deriveMatchJournalAuthorityStartedHead } from '../matchJournalAuthorityStartedDerived';

const MATCH_ID = 'match-derived-started';
const AT = '2026-09-15T00:00:00.000Z';

function meta(): IMatchMeta {
  return {
    matchId: MATCH_ID,
    hostPlayerId: 'p1',
    playerIds: ['p1', 'p2'],
    sideAssignments: [],
    status: 'lobby',
    createdAt: AT,
    updatedAt: AT,
    config: { mapRadius: 4, turnLimit: 5 },
  };
}

function event(sequence: number): IGameEvent {
  return {
    id: `evt-${sequence}`,
    gameId: MATCH_ID,
    sequence,
    type: GameEventType.PhaseChanged,
    timestamp: AT,
    turn: 1,
    phase: GamePhase.Movement,
    payload: { fromPhase: GamePhase.Initiative, toPhase: GamePhase.Movement },
  } as unknown as IGameEvent;
}

/** The one-time fact the OLD (still-off) task-2.3/2.4 path writes. */
function startedFact(): IMatchJournalAuthorityStarted {
  return {
    matchId: MATCH_ID,
    commandId: 'cmd-1',
    firstRevision: 0,
    lastRevision: 1,
    head: {
      streamType: 'match',
      streamId: MATCH_ID,
      branchId: MATCH_BASELINE_BRANCH_ID,
      revision: 1,
      digest: 'd'.repeat(64),
      effectiveGeneration: MATCH_BASELINE_FIRST_GENERATION,
    },
    committedAt: AT,
  };
}

function batch(started?: IMatchJournalAuthorityStarted): IMatchCommandBatch {
  return {
    commandId: 'cmd-1',
    actorId: 'p1',
    expectedRevision: 0,
    events: [event(0), event(1)],
    expectedPostStateDigest: 'digest-1',
    ...(started ? { journalAuthorityStarted: started } : {}),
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

/** The legacy marker read, kept separate from the derived answer. */
function marker(): Promise<IMatchJournalAuthorityStarted | null> {
  return store.getJournalAuthorityStarted(MATCH_ID);
}

function derived(): boolean {
  return (
    deriveMatchJournalAuthorityStartedHead(store, MATCH_ID).kind === 'started'
  );
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'derived-started-'));
  matchDbPath = path.join(dir, 'multiplayer-matches.db');
  resetSQLiteService();
  openCampaign();
  _resetJournalMirrorFailuresForTests();
  _setCombatJournalAuthorityModeForTests('enabled');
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

describe('journal-authority "started" derived from the mirrored stream', () => {
  it('answers started once a batch is committed through the mirror', async () => {
    const result = await store.appendCommandBatch!(MATCH_ID, batch());

    expect(result.kind).toBe('committed');
    expect(derived()).toBe(true);
  });

  it('still answers started after a cold reopen of both databases', async () => {
    await store.appendCommandBatch!(MATCH_ID, batch());

    store.close();
    resetSQLiteService();
    openCampaign();
    store = openStore();

    expect(derived()).toBe(true);
  });

  it('is not flipped by the legacy marker the old path writes', async () => {
    // The discriminating row for sub-prefix (2): a repoint that reads
    // the marker under a derived NAME would pass every other row here.
    _setCombatJournalAuthorityModeForTests('off');

    await store.appendCommandBatch!(MATCH_ID, batch(startedFact()));

    expect((await marker())?.commandId).toBe('cmd-1');
    expect(derived()).toBe(false);
  });

  it('refuses typed rather than answering not-started on a corrupt head', async () => {
    await store.appendCommandBatch!(MATCH_ID, batch());
    // A head naming a non-effective branch is persisted corruption, not
    // "never started". Answering false would hide it behind a legal
    // answer; History B refuses this shape MATCH_QUARANTINED upstream.
    getSQLiteService()
      .getDatabase()
      .prepare(
        `UPDATE event_history_branches SET status = 'superseded'
          WHERE stream_type = 'match' AND stream_id = ?`,
      )
      .run(MATCH_ID);

    expect(() => derived()).toThrow(EventHistoryBranchError);
  });
});
