/**
 * Ordinary restart recovery consults the journal head. The head decides
 * whether the stream is journal-started, which branch it answers on, and the
 * revision the rebuild stops at. The event bytes come from the match store.
 *
 * Real boundary only: two temp-file SQLite databases opened the way
 * production opens them (match db + campaign capability db), and every
 * recovery row runs after a COLD REOPEN of both.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { type IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import {
  _resetJournalMirrorFailuresForTests,
  _setCombatJournalAuthorityModeForTests,
  getJournalMirrorFailureCount,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';

import { DurableMatchStore } from '../DurableMatchStore';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { recoverActiveMatches } from '../MatchRecovery';
import { ServerMatchHost } from '../ServerMatchHost';
import { digestCommandPostState } from '../ServerMatchHostDecision';
import { openingEvents, sessionFrom } from './recoveryOpening.test-helpers';

const MATCH_ID = 'match-recovery-journal-head';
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

/** A legacy-only append, i.e. the shape that never reaches the mirror. */
function unmirroredEvent(sequence: number): IGameEvent {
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

let dir = '';
let matchDbPath = '';
let campaignDbPath = '';
let store: DurableMatchStore;

function openCampaign(): void {
  getSQLiteService({ path: campaignDbPath }).initialize();
}

function openStore(): DurableMatchStore {
  return new DurableMatchStore({
    path: matchDbPath,
    capabilityDb: () => getSQLiteService().getDatabase(),
  });
}

/**
 * Commit the stream's first batch through the real store path. Only a first
 * batch, on an empty log, makes the mirror install a head.
 */
async function commitFirstBatch(): Promise<readonly IGameEvent[]> {
  const events = await openingEvents(meta());
  const projected = sessionFrom(MATCH_ID, events);
  const result = await store.appendCommandBatch!(MATCH_ID, {
    commandId: 'cmd-1',
    actorId: 'p1',
    expectedRevision: events[0].sequence,
    events,
    expectedPostStateDigest: digestCommandPostState(projected.getSession()),
  });
  expect(result.kind).toBe('committed');
  return events;
}

/** Close both databases and reopen them on the same files. */
function coldReopen(): void {
  store.close();
  resetSQLiteService();
  openCampaign();
  store = openStore();
}

function effectiveHeadBranchId(): string | null {
  const db = getSQLiteService().getDatabase();
  return (
    new SQLiteEventHistoryBranchStore(db).readEffectiveHead(
      matchStreamRef(MATCH_ID),
    )?.branchId ?? null
  );
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'recovery-journal-head-'));
  matchDbPath = path.join(dir, 'multiplayer-matches.db');
  campaignDbPath = path.join(dir, 'mekstation.db');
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

describe('restart recovery rebuilds the live host from the journal head', () => {
  it('rebuilds a mirrored stream through its journal head, matching the pre-restart state', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    const events = await commitFirstBatch();
    const before = digestReplayCheckpointState(
      foldMatchSession(MATCH_ID, events),
    );
    coldReopen();
    // The mirror installed the baseline head.
    expect(effectiveHeadBranchId()).toBe(MATCH_BASELINE_BRANCH_ID);

    const result = await recoverActiveMatches(store);

    expect(result.failed).toStrictEqual([]);
    expect(result.blocked).toStrictEqual([]);
    const host = result.hosts.get(MATCH_ID);
    expect(host).toBeDefined();
    expect(digestReplayCheckpointState(host!.getSessionForTests())).toBe(
      before,
    );
  });

  it('leaves the legacy rebuild unchanged for a stream the mirror never started', async () => {
    // Mode off: nothing mirrors, so no journal row of any kind exists.
    const events = await openingEvents(meta());
    for (const event of events) {
      await store.appendEvent(MATCH_ID, event);
    }
    const before = digestReplayCheckpointState(
      foldMatchSession(MATCH_ID, events),
    );
    coldReopen();
    expect(effectiveHeadBranchId()).toBeNull();

    const result = await recoverActiveMatches(store);

    expect(result.failed).toStrictEqual([]);
    expect(result.blocked).toStrictEqual([]);
    const host = result.hosts.get(MATCH_ID);
    expect(host).toBeDefined();
    expect(digestReplayCheckpointState(host!.getSessionForTests())).toBe(
      before,
    );
  });

  it('refuses typed when the journal head and the legacy log disagree, and serves nothing', async () => {
    _setCombatJournalAuthorityModeForTests('enabled');
    const events = await commitFirstBatch();
    // One append straight past the batch boundary: the mirror never sees it,
    // so the legacy log now runs one revision past the head.
    await store.appendEvent(MATCH_ID, unmirroredEvent(events.length));
    coldReopen();

    const result = await recoverActiveMatches(store);

    expect(result.hosts.has(MATCH_ID)).toBe(false);
    expect(result.failed).toStrictEqual([MATCH_ID]);
    expect(result.blocked).toStrictEqual([
      {
        matchId: MATCH_ID,
        reason: 'partial-history',
        evidence: [
          `stored receipts cover missing revisions ${events.length}..${events.length - 1}; match log holds ${events.length + 1} events`,
        ],
      },
    ]);
  });

  it('stays on the legacy path for a match whose opening events were never seeded into the journal', async () => {
    // Opening events appended without a seed never reach the mirror. The
    // first command batch is not the first of the battle, so it is not
    // mirrored and installs no head; no head is the legacy path.
    _setCombatJournalAuthorityModeForTests('enabled');
    const events = await openingEvents(meta());
    for (const event of events) {
      await store.appendEvent(MATCH_ID, event);
    }
    const followUp = unmirroredEvent(events.length);
    const result = await store.appendCommandBatch!(MATCH_ID, {
      commandId: 'cmd-after-create',
      actorId: 'p1',
      expectedRevision: followUp.sequence,
      events: [followUp],
      expectedPostStateDigest: null,
    });
    expect(result.kind).toBe('committed');
    expect(getJournalMirrorFailureCount()).toBe(0);
    expect(effectiveHeadBranchId()).toBeNull();

    coldReopen();
    const recovered = await recoverActiveMatches(store);

    expect(recovered.blocked).toStrictEqual([]);
    expect(recovered.hosts.has(MATCH_ID)).toBe(true);
  });
});
