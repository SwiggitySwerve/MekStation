/**
 * The journal arm of restart recovery goes through the same checkpoint door as
 * the legacy arm. Matches are really seeded: with the journal enabled, then
 * recovered with mirroring off.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { ReplayQuarantineRegistry } from '@/lib/events/replay/ReplayQuarantineRegistry';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { DurableMatchStore } from '../DurableMatchStore';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { recoverActiveMatches } from '../MatchRecovery';
import { consultMatchRecoveryJournalHead } from '../MatchRecoveryJournalHead';
import { doorLog } from './matchRecoveryDoorLog.test-helpers';

const MATCH_ID = 'match-journal-arm-door';
const STREAM = matchStreamRef(MATCH_ID);
const AT = '2026-09-15T00:00:00.000Z';
const SCOPE = { authorityType: 'match', authorityId: MATCH_ID } as const;

const {
  events: EVENTS,
  headRevision: HEAD_REVISION,
  digest: FULL_DIGEST,
} = doorLog(MATCH_ID, AT);

const META: IMatchMeta = {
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
  config: { mapRadius: 6, turnLimit: 5, fogOfWar: true },
};

let dir = '';
let store: DurableMatchStore | undefined;

function primary() {
  return getSQLiteService().getDatabase();
}

/** Seeds the match with the mode on and leaves it off for recovery. */
async function seedJournalPathMatch(
  events: readonly IGameEvent[],
): Promise<void> {
  await store!.createMatch(META);
  for (const event of events) await store!.appendEvent(MATCH_ID, event);
  _setCombatJournalAuthorityModeForTests('enabled');
  await store!.seedJournalFromInitialEvents!(MATCH_ID, events);
  _setCombatJournalAuthorityModeForTests('off');
}

beforeEach(async () => {
  _setCombatJournalAuthorityModeForTests('off');
  dir = await mkdtemp(path.join(tmpdir(), 'match-journal-arm-door-'));
  resetSQLiteService();
  getSQLiteService({ path: path.join(dir, 'mekstation.db') }).initialize();
  store = new DurableMatchStore({
    path: path.join(dir, 'multiplayer-matches.db'),
    capabilityDb: primary,
  });
});

afterEach(async () => {
  _setCombatJournalAuthorityModeForTests(null);
  store?.close();
  store = undefined;
  resetSQLiteService();
  await rm(dir, { recursive: true, force: true, maxRetries: 3 });
});

describe('the journal recovery arm goes through the checkpoint door', () => {
  /**
   * An effective head without its stream head reads as revision 0, so head 0
   * meets an empty log. An active match with no events must be refused.
   */
  it('refuses an active journal-path match that holds no events', async () => {
    await store!.createMatch(META);
    const db = primary();
    db.prepare(
      `INSERT INTO event_journal_stream_heads
         (stream_type, stream_id, branch_id, stream_revision, event_digest)
       VALUES (?, ?, 'root', 1, ?)`,
    ).run(STREAM.streamType, STREAM.streamId, 'b'.repeat(64));
    expect(
      new SQLiteEventHistoryBranchStore(db).backfillGenesisBranches(),
    ).toBe(1);
    db.prepare(
      `DELETE FROM event_journal_stream_heads
        WHERE stream_type = ? AND stream_id = ?`,
    ).run(STREAM.streamType, STREAM.streamId);

    expect(
      await consultMatchRecoveryJournalHead(store!, MATCH_ID),
    ).toStrictEqual({
      kind: 'journal',
      branchId: 'root',
      headRevision: 0,
      events: [],
    });

    const result = await recoverActiveMatches(store!);

    expect(result.hosts.size).toBe(0);
    expect(result.failed).toStrictEqual([MATCH_ID]);
    expect(result.blocked).toStrictEqual([
      { matchId: MATCH_ID, reason: 'empty-history', evidence: [MATCH_ID] },
    ]);
  });

  // Revisions are whole and contiguous; only an event id repeats.
  it('refuses a journal-path match whose event identity repeats', async () => {
    const duplicated = EVENTS.map((event, index) =>
      index === 1 ? { ...event, id: EVENTS[0]!.id } : event,
    );
    await seedJournalPathMatch(duplicated);

    // Still the journal arm, and still contiguous: only identity is wrong.
    expect(
      await consultMatchRecoveryJournalHead(store!, MATCH_ID),
    ).toMatchObject({ kind: 'journal', headRevision: HEAD_REVISION });

    const result = await recoverActiveMatches(store!);

    expect(result.hosts.size).toBe(0);
    expect(result.failed).toStrictEqual([MATCH_ID]);
    expect(result.blocked).toStrictEqual([
      {
        matchId: MATCH_ID,
        reason: 'duplicate-receipt',
        evidence: [
          `${EVENTS[0]!.id} appears at revisions ${EVENTS[0]!.sequence} and ${EVENTS[1]!.sequence}`,
        ],
      },
    ]);
  });

  it('quarantines the corrupt journal-path match, and only it', async () => {
    const duplicated = EVENTS.map((event, index) =>
      index === 1 ? { ...event, id: EVENTS[0]!.id } : event,
    );
    await seedJournalPathMatch(duplicated);
    const quarantine = new ReplayQuarantineRegistry();

    await recoverActiveMatches(store!, quarantine);

    expect(quarantine.recordFor(SCOPE)).toMatchObject({
      scope: SCOPE,
      reason: 'duplicate-receipt',
    });
    expect(
      quarantine.isQuarantined({
        authorityType: 'match',
        authorityId: 'other',
      }),
    ).toBe(false);
  });
});
