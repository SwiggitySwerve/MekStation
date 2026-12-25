/**
 * Seam 17.1 admission. Harness matches the rewind-commit suite.
 * The pin row calls the shipped commit so 13.4 still refuses.
 */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IGmAuthorityContext } from '@/types/interventions';

import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  COORDINATED_OUTCOME_CORRECTION_KIND,
  admitCoordinatedOutcomeCorrection,
  type ICoordinatedOutcomeCorrectionIntent,
} from '../CoordinatedOutcomeCorrection';

const MATCH_ID = 'stream-1';
const STREAM = { streamType: 'match', streamId: MATCH_ID } as const;
const AT = '2026-09-02T00:00:00.000Z';
const HEAD = 4;
const TARGET = 2;
const OUTCOME = 'outcome-1';
const INBOX_DIGEST = 'a'.repeat(64);

describe('admitCoordinatedOutcomeCorrection', () => {
  let dir: string;
  let db: Database.Database;

  beforeEach(async () => {
    jest
      .spyOn(SQLiteEventHistoryBranchStore.prototype, 'backfillGenesisBranches')
      .mockImplementation(() => {
        throw new Error('writer-only fixture must not backfill');
      });
    dir = await mkdtemp(path.join(tmpdir(), 'outcome-correction-'));
    resetSQLiteService();
    const service = getSQLiteService({ path: path.join(dir, 'correction.db') });
    service.initialize();
    db = service.getDatabase();
    await seedJournal();
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function branches(): SQLiteEventHistoryBranchStore {
    return new SQLiteEventHistoryBranchStore(db);
  }

  /**
   * Appends four probe events to the match stream through the shipped
   * writer and asserts its first append installed exactly one effective
   * genesis branch and one effective head, without a global backfill.
   */
  async function seedJournal(): Promise<void> {
    const result = await new SQLiteEventJournal(db, () => AT).append({
      ...STREAM,
      expectedBranchId: 'root',
      expectedRevision: 0,
      commandId: 'command-1',
      principal: {
        actorKind: 'human',
        actorId: 'player-1',
        authorityType: 'host',
        authorityId: 'host-1',
      },
      events: [1, 2, 3, 4].map((index) => ({
        eventId: `event-${index}`,
        eventType: 'probe_damage',
        eventVersion: 1,
        correlationId: 'correlation-1',
        causationEventIds: [],
        occurredAt: AT,
        payload: { amount: index },
        entityRefs: [
          { entityType: 'unit', entityId: 'unit-a', role: 'subject' },
        ],
      })),
    });
    expect(result.kind).toBe('committed');
    expect(branches().listBranches(STREAM)).toMatchObject([
      { branchId: 'root', ancestorDepth: 0, status: 'effective' },
    ]);
    expect(branches().readEffectiveHead(STREAM)).toMatchObject({
      branchId: 'root',
      effectiveGeneration: 1,
    });
  }

  function seedInbox(): void {
    db.prepare(
      `INSERT INTO campaign_combat_outcome_inbox
         (outcome_id, outcome_version, campaign_id, command_id, command_digest,
          first_stream_revision, last_stream_revision, first_commit_position,
          last_commit_position, received_at)
       VALUES (?, 1, 'campaign-1', 'cmd-1', ?, 1, 1, 1, 1, ?)`,
    ).run(OUTCOME, INBOX_DIGEST, AT);
  }

  function digest(revision: number): string {
    return (
      db
        .prepare(
          `SELECT event_digest AS digest FROM event_journal_events
            WHERE stream_id = ? AND stream_revision = ?`,
        )
        .get(MATCH_ID, revision) as { readonly digest: string }
    ).digest;
  }

  function gm(role: IGmAuthorityContext['role'] = 'gm'): IGmAuthorityContext {
    return {
      actorId: 'gm-1',
      role,
      gameId: MATCH_ID,
      ownedStateRefs: [`game:${MATCH_ID}`],
    };
  }

  function intent(
    overrides: Partial<ICoordinatedOutcomeCorrectionIntent> = {},
  ): ICoordinatedOutcomeCorrectionIntent {
    return {
      kind: COORDINATED_OUTCOME_CORRECTION_KIND,
      matchId: MATCH_ID,
      outcomeId: OUTCOME,
      outcomeVersion: 2,
      targetRevision: TARGET,
      expectedBranchId: 'root',
      expectedRevision: HEAD,
      expectedDigest: INBOX_DIGEST,
      expectedGeneration: 1,
      actor: 'gm-1',
      ...overrides,
    };
  }

  function census(): Record<string, unknown> {
    const rows = (table: string, order: string): unknown[] =>
      db.prepare(`SELECT * FROM ${table} ORDER BY ${order}`).all();
    return {
      branches: rows('event_history_branches', 'branch_id'),
      heads: rows('event_history_effective_heads', 'stream_id'),
      supersessions: rows(
        'event_history_supersessions',
        'superseded_branch_id',
      ),
      leases: rows('event_history_correction_leases', 'lease_id'),
      manifests: rows(
        'event_history_artifact_manifests',
        'candidate_branch_id',
      ),
      journal: rows('event_journal_events', 'stream_revision'),
      inbox: rows(
        'campaign_combat_outcome_inbox',
        'outcome_id, outcome_version',
      ),
    };
  }

  it('GM correction at delivered+1 is accepted-pending-saga and writes only the admission', () => {
    seedInbox();
    const before = census();
    const result = admitCoordinatedOutcomeCorrection(
      { db, branches: branches(), priorHeadRevision: HEAD },
      gm(),
      intent(),
    );
    // Predicted red: Expected "accepted-pending-saga" Received "refused"
    expect(result).toEqual({
      kind: 'accepted-pending-saga',
      matchId: MATCH_ID,
      outcomeId: OUTCOME,
      outcomeVersion: 2,
      deliveredVersion: 1,
      targetRevision: TARGET,
    });
    expect(census()).toStrictEqual(before);
  });

  it('mismatched expectedDigest is refused expected-digest-mismatch and writes nothing', () => {
    seedInbox();
    const before = census();
    const result = admitCoordinatedOutcomeCorrection(
      { db, branches: branches(), priorHeadRevision: HEAD },
      gm(),
      intent({ expectedDigest: 'b'.repeat(64) }),
    );
    expect(result).toMatchObject({
      kind: 'refused',
      reason: 'expected-digest-mismatch',
    });
    expect(census()).toStrictEqual(before);
  });

  it('empty expectedDigest is refused expected-digest-mismatch and writes nothing', () => {
    seedInbox();
    const before = census();
    const result = admitCoordinatedOutcomeCorrection(
      { db, branches: branches(), priorHeadRevision: HEAD },
      gm(),
      intent({ expectedDigest: '' }),
    );
    expect(result).toMatchObject({
      kind: 'refused',
      reason: 'expected-digest-mismatch',
    });
    expect(census()).toStrictEqual(before);
  });

  it('version delivered+2 is refused version-not-next', () => {
    seedInbox();
    const before = census();
    const result = admitCoordinatedOutcomeCorrection(
      { db, branches: branches(), priorHeadRevision: HEAD },
      gm(),
      intent({ outcomeVersion: 3 }),
    );
    expect(result).toMatchObject({
      kind: 'refused',
      reason: 'version-not-next',
    });
    expect(census()).toStrictEqual(before);
  });

  it('undelivered outcome is refused outcome-not-delivered', () => {
    const before = census();
    const result = admitCoordinatedOutcomeCorrection(
      { db, branches: branches(), priorHeadRevision: HEAD },
      gm(),
      intent(),
    );
    expect(result).toMatchObject({
      kind: 'refused',
      reason: 'outcome-not-delivered',
    });
    expect(census()).toStrictEqual(before);
  });

  it('non-GM is refused gm-role-required', () => {
    seedInbox();
    const before = census();
    const result = admitCoordinatedOutcomeCorrection(
      { db, branches: branches(), priorHeadRevision: HEAD },
      gm('player'),
      intent(),
    );
    expect(result).toMatchObject({
      kind: 'refused',
      reason: 'gm-role-required',
    });
    expect(census()).toStrictEqual(before);
  });

  it('stale expected revision is refused STALE_REVISION', () => {
    seedInbox();
    const before = census();
    const result = admitCoordinatedOutcomeCorrection(
      { db, branches: branches(), priorHeadRevision: HEAD },
      gm(),
      intent({ expectedRevision: HEAD - 1 }),
    );
    expect(result).toMatchObject({ kind: 'refused', reason: 'STALE_REVISION' });
    expect(census()).toStrictEqual(before);
  });
});
