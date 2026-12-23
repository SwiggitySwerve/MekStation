/**
 * @spec openspec/specs/campaign-authority/spec.md
 * @spec openspec/specs/event-store/spec.md
 */
import type Database from 'better-sqlite3';

import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { applyCampaignEvent } from '@/lib/campaign/sync/applyCampaignEvent';
import { computeCampaignStateDigest } from '@/lib/campaign/sync/campaignStateDigest';
import {
  toJournalBatch,
  type ICampaignJournalEnvelope,
} from '@/lib/campaign/sync/JournalCampaignEventStore';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import {
  EVENT_JOURNAL_MAX_PAGE_SIZE,
  ROOT_EVENT_BRANCH_ID,
} from '@/lib/events/journal/EventJournalContract';
import * as JournalSchemas from '@/lib/events/journal/EventJournalSchemas';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  createEmptyCampaignState,
  type ICampaignAuthoritativeState,
  type ICampaignEvent,
} from '@/types/campaign/CampaignSync';

import { executeSoloCampaignCommand } from '../campaignCommandPipeline';
import { campaignStreamRef } from '../campaignLaunchHead';
import { readSoloSource } from '../soloAuthority';
import { createSoloCampaign, readSoloRules } from '../soloCampaign';
import { readSoloJournalState } from '../soloJournal';
import {
  getSoloSnapshotProofCache,
  SOLO_PROOF_CACHE_MAX_ENTRIES,
} from '../soloJournalProofCache';
import { saveSoloProgress } from '../soloProgress';

const BASE = { baseId: 'mekstation', baseVersion: 1 } as const;
const RULES_A = { ...BASE, overrides: { rangedPenaltyPerWound: 0 } } as const;
const RULES_B = {
  ...BASE,
  overrides: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' as const },
} as const;

function makeDraft(id: string) {
  const campaign = buildPopulatedCampaign();
  return buildSerializedCampaign(
    { ...campaign, id, forces: new Map() },
    'test-device',
    0,
  );
}

function referenceReadSoloJournalState(
  db: Database.Database,
  campaignId: string,
  revision: number,
  baseRevision?: number,
): {
  readonly journalState: ICampaignAuthoritativeState;
  readonly journalBase: ICampaignAuthoritativeState | undefined;
} {
  const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(db);
  let state = createEmptyCampaignState(campaignId);
  let journalBase: ICampaignAuthoritativeState | undefined;
  let afterRevision = 0;
  for (;;) {
    const page = journal.readStreamPage({
      ...campaignStreamRef(campaignId),
      branchId: ROOT_EVENT_BRANCH_ID,
      afterRevision,
      limit: EVENT_JOURNAL_MAX_PAGE_SIZE,
    });
    for (const row of page) {
      state = applyCampaignEvent(state, row.payload.campaignEvent);
      afterRevision = row.streamRevision;
      if (afterRevision === baseRevision) journalBase = state;
    }
    if (page.length < EVENT_JOURNAL_MAX_PAGE_SIZE) break;
  }
  if (afterRevision !== revision) {
    throw new Error('Campaign journal head disagrees with the event log');
  }
  return { journalState: state, journalBase };
}

function canonicalResult(res: {
  readonly journalState: ICampaignAuthoritativeState;
  readonly journalBase: ICampaignAuthoritativeState | undefined;
}): string {
  return canonicalizeJsonV1({
    journalState: res.journalState,
    journalBase: res.journalBase ?? null,
    hasBase: res.journalBase !== undefined,
  });
}

describe('readSoloJournalState content-addressed snapshot proof cache', () => {
  let dir: string;
  const db = () => getSQLiteService().getDatabase();

  function reopen() {
    resetSQLiteService();
    getSQLiteService({ path: join(dir, 'solo-proof.db') }).initialize();
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'mekstation-solo-proof-'));
    reopen();
  });

  afterEach(() => {
    jest.restoreAllMocks();
    resetSQLiteService();
    rmSync(dir, { recursive: true, force: true });
  });

  function createHistory(campaignId: string, targetRevision: number) {
    const access = createSoloCampaign(makeDraft(campaignId), 'journal');
    const rulesCycle = [RULES_A, RULES_B, { ...BASE, overrides: {} }];
    let step = 0;
    for (;;) {
      const current = readSoloRules(access);
      if (current.head.kind !== 'head') throw new Error('expected head');
      if (current.head.revision >= targetRevision) break;
      step += 1;
      if (step % 2 === 1) {
        executeSoloCampaignCommand(access, {
          kind: 'SetHouseRules',
          commandId: `${campaignId}-rules-${step}`,
          expected: current.head,
          selection: rulesCycle[step % rulesCycle.length],
        });
      } else {
        db()
          .transaction(() => {
            const source = readSoloSource(db(), access);
            const body = source.record.body;
            saveSoloProgress(db(), access, source, {
              ...body,
              updatedAt: new Date(
                Date.parse('2026-08-01T00:00:00.000Z') + step * 1000,
              ).toISOString(),
              finances: {
                ...body.finances,
                balance: body.finances.balance + 250,
              },
            });
          })
          .immediate();
      }
    }
    return access;
  }

  it('avoids repeated per-row digest/schema/state verification on warm reads while still reading SQLite rows and relations', () => {
    const campaignId = 'warm-reuse';
    const access = createHistory(campaignId, 8);

    // Cold read populates proofs for all 8 immutable snapshots.
    const cold = readSoloJournalState(db(), campaignId, 8);

    const hydrateParseSpy = jest.spyOn(
      JournalSchemas.StoredEventSchema,
      'safeParse',
    );
    const upcastSpy = jest.spyOn(ReplaySchemaRegistry.prototype, 'upcast');

    const sqlSeen: string[] = [];
    const handle = db();
    const originalPrepare = handle.prepare.bind(handle);
    const prepareSpy = jest
      .spyOn(handle, 'prepare')
      .mockImplementation((sql: string) => {
        sqlSeen.push(sql);
        return originalPrepare(sql);
      });

    const warm = readSoloJournalState(db(), campaignId, 8);
    prepareSpy.mockRestore();

    expect(canonicalResult(warm)).toBe(canonicalResult(cold));
    // Must ALWAYS query SQLite events + causations + entity_refs (never trust head/handle alone).
    expect(sqlSeen.some((s) => s.includes('FROM event_journal_events'))).toBe(
      true,
    );
    expect(
      sqlSeen.some((s) => s.includes('FROM event_journal_causations')),
    ).toBe(true);
    expect(
      sqlSeen.some((s) => s.includes('FROM event_journal_entity_refs')),
    ).toBe(true);
    // Warm read must not re-run row hydration/digest or schema upcast for unchanged cached snapshots.
    expect(hydrateParseSpy).toHaveBeenCalledTimes(0);
    expect(upcastSpy).toHaveBeenCalledTimes(0);

    // Append 1 new revision via real SetHouseRules command -> its internal pre-read
    // (rev 1..8) and post-commit read (rev 1..9) must verify ONLY the 1 new rev 9 row!
    const cur = readSoloRules(access);
    const nextSelection =
      cur.rules.selection.overrides.hullDownCover === 'stack'
        ? { ...BASE, overrides: {} }
        : RULES_B;
    hydrateParseSpy.mockClear();
    upcastSpy.mockClear();
    executeSoloCampaignCommand(access, {
      kind: 'SetHouseRules',
      commandId: 'inc-rev-9',
      expected: cur.head,
      selection: nextSelection,
    });
    // Note: SQLiteEventJournalWriter.verifyHead hydrates rev 8 once on append, plus
    // soloJournal's post-commit read verifies ONLY rev 9 -> upcast runs exactly once!
    expect(upcastSpy).toHaveBeenCalledTimes(1);

    // Next read at rev 9 is already warm (0 re-verifications).
    hydrateParseSpy.mockClear();
    upcastSpy.mockClear();
    const rev9 = readSoloJournalState(db(), campaignId, 9);
    expect(hydrateParseSpy).toHaveBeenCalledTimes(0);
    expect(upcastSpy).toHaveBeenCalledTimes(0);

    // Direct append of rev 10 without an intermediate soloJournal read -> first
    // readSoloJournalState(10) verifies ONLY the 1 new rev 10 row (1 hydrate + 1 upcast).
    const nextState: ICampaignAuthoritativeState = {
      ...rev9.journalState,
      day: rev9.journalState.day + 1,
    };
    const rev10Event: ICampaignEvent<'CampaignSnapshotPublished'> = {
      type: 'CampaignSnapshotPublished',
      campaignId,
      sequence: 9,
      ts: '2026-08-10T00:00:00.000Z',
      authorPlayerId: 'owner-1',
      scope: 'campaign',
      payload: { state: nextState, revision: 9 },
    };
    db()
      .transaction(() => {
        const res = new SQLiteEventJournal<ICampaignJournalEnvelope>(
          db(),
        ).appendInBorrowedTransaction(
          toJournalBatch({
            campaignId,
            commandId: 'direct-rev-10',
            events: [rev10Event],
            expectedPostStateDigest: computeCampaignStateDigest(nextState),
          }),
        );
        if (res.kind !== 'committed') throw new Error(res.kind);
      })
      .immediate();

    hydrateParseSpy.mockClear();
    upcastSpy.mockClear();
    const inc = readSoloJournalState(db(), campaignId, 10);
    expect(hydrateParseSpy).toHaveBeenCalledTimes(1);
    expect(upcastSpy).toHaveBeenCalledTimes(1);
    hydrateParseSpy.mockRestore();
    upcastSpy.mockRestore();
    expect(canonicalResult(inc)).toBe(
      canonicalResult(referenceReadSoloJournalState(db(), campaignId, 10)),
    );
  });

  it('matches reference reads and failures across baseRevision variants, empty stream and invalid inputs', () => {
    const campaignId = 'parity-check';
    createHistory(campaignId, 8);

    // Cold + warm parity across every baseRevision boundary
    for (const baseRev of [undefined, 0, 1, 4, 8, 99]) {
      const ref = referenceReadSoloJournalState(db(), campaignId, 8, baseRev);
      const res1 = readSoloJournalState(db(), campaignId, 8, baseRev);
      const res2 = readSoloJournalState(db(), campaignId, 8, baseRev);
      expect(canonicalResult(res1)).toBe(canonicalResult(ref));
      expect(canonicalResult(res2)).toBe(canonicalResult(ref));
    }

    // Empty stream at revision 0
    const empty = readSoloJournalState(db(), 'never-created', 0);
    expect(empty.journalState).toEqual(
      createEmptyCampaignState('never-created'),
    );
    expect(empty.journalBase).toBeUndefined();

    // Failure parity
    expect(() => readSoloJournalState(db(), campaignId, 7)).toThrow(
      /head disagrees/,
    );
    expect(() => readSoloJournalState(db(), campaignId, 9)).toThrow(
      /head disagrees/,
    );
    expect(() => readSoloJournalState(db(), 'other-campaign', 8)).toThrow(
      /head disagrees/,
    );
    expect(() => readSoloJournalState(db(), '   ', 0)).toThrow();
  });

  it('catches fixed-head row, column, whitespace and relation tampering even when cache is warm', () => {
    const campaignId = 'tamper-fixed-head';
    createHistory(campaignId, 8);

    // Warm cache at fixed head 8
    const baseline = readSoloJournalState(db(), campaignId, 8);
    expect(baseline.journalState.campaignId).toBe(campaignId);

    // 1. Extra entity_ref inserted on rev 1 at fixed head 8
    db().exec('SAVEPOINT sp_extra_ref');
    try {
      db()
        .prepare(
          `INSERT INTO event_journal_entity_refs (event_id, commit_position, entity_type, entity_id, role)
           SELECT event_id, commit_position, 'unit', 'tampered-unit', 'observer'
             FROM event_journal_events
            WHERE stream_id = ? AND stream_revision = 1`,
        )
        .run(campaignId);
      expect(() => readSoloJournalState(db(), campaignId, 8)).toThrow(
        /digest is invalid/,
      );
    } finally {
      db().exec('ROLLBACK TO sp_extra_ref; RELEASE sp_extra_ref');
    }

    // 2. Deleted entity_ref on rev 1 at fixed head 8
    db().exec('SAVEPOINT sp_del_ref');
    try {
      db().exec('DROP TRIGGER event_journal_entity_refs_no_delete');
      db()
        .prepare(
          `DELETE FROM event_journal_entity_refs
            WHERE event_id = (
              SELECT event_id FROM event_journal_events
               WHERE stream_id = ? AND stream_revision = 1
            )`,
        )
        .run(campaignId);
      expect(() => readSoloJournalState(db(), campaignId, 8)).toThrow(
        /digest is invalid/,
      );
    } finally {
      db().exec('ROLLBACK TO sp_del_ref; RELEASE sp_del_ref');
    }

    // 3. Extra causation inserted on rev 1 at fixed head 8
    db().exec('SAVEPOINT sp_cause');
    try {
      db()
        .prepare(
          `INSERT INTO event_journal_causations (event_id, commit_position, causation_event_id)
           SELECT event_id, commit_position, 'forged-cause-1'
             FROM event_journal_events
            WHERE stream_id = ? AND stream_revision = 1`,
        )
        .run(campaignId);
      expect(() => readSoloJournalState(db(), campaignId, 8)).toThrow(
        /digest is invalid/,
      );
    } finally {
      db().exec('ROLLBACK TO sp_cause; RELEASE sp_cause');
    }

    // 4. Raw payload_json whitespace-only change on mid-stream rev 4 MUST miss cache and re-verify that row
    db().exec('SAVEPOINT sp_ws');
    try {
      db().exec('DROP TRIGGER event_journal_events_no_update');
      db()
        .prepare(
          `UPDATE event_journal_events
              SET payload_json = replace(payload_json, '"balance":', '"balance": ')
            WHERE stream_id = ? AND stream_revision = 4`,
        )
        .run(campaignId);
      const hydrateSpy = jest.spyOn(
        JournalSchemas.StoredEventSchema,
        'safeParse',
      );
      const afterWs = readSoloJournalState(db(), campaignId, 8);
      expect(canonicalResult(afterWs)).toBe(canonicalResult(baseline));
      expect(hydrateSpy).toHaveBeenCalledTimes(1);
      hydrateSpy.mockRestore();

      // 5. Semantic payload_json tamper on rev 4 -> digest invalid
      db()
        .prepare(
          `UPDATE event_journal_events
              SET payload_json = json_set(payload_json, '$.campaignEvent.payload.state.balance', 999999999)
            WHERE stream_id = ? AND stream_revision = 4`,
        )
        .run(campaignId);
      expect(() => readSoloJournalState(db(), campaignId, 8)).toThrow(
        /digest is invalid/,
      );

      // 6. Malformed payload_json on rev 4 -> invalid payload JSON
      db()
        .prepare(
          `UPDATE event_journal_events
              SET payload_json = '{not-json'
            WHERE stream_id = ? AND stream_revision = 4`,
        )
        .run(campaignId);
      expect(() => readSoloJournalState(db(), campaignId, 8)).toThrow(
        /invalid payload JSON/,
      );
    } finally {
      db().exec('ROLLBACK TO sp_ws; RELEASE sp_ws');
    }

    // 7. Non-payload column tamper (authority_id, actor_id, recorded_at) at fixed head 8
    for (const [column, value] of [
      ['authority_id', 'forged-authority'],
      ['actor_id', 'forged-actor'],
      ['recorded_at', '2099-01-01T00:00:00.000Z'],
    ] as const) {
      db().exec('SAVEPOINT sp_col');
      try {
        db().exec('DROP TRIGGER event_journal_events_no_update');
        db()
          .prepare(
            `UPDATE event_journal_events SET ${column} = ? WHERE stream_id = ? AND stream_revision = 4`,
          )
          .run(value, campaignId);
        expect(() => readSoloJournalState(db(), campaignId, 8)).toThrow(
          /digest is invalid/,
        );
      } finally {
        db().exec('ROLLBACK TO sp_col; RELEASE sp_col');
      }
    }

    // 8. Deleted mid-stream row while remaining rows stay unchanged (cache HIT on rev 5 with broken chain!)
    db().exec('SAVEPOINT sp_gap');
    try {
      db().exec('DROP TRIGGER event_journal_events_no_delete');
      db().exec('DROP TRIGGER event_journal_entity_refs_no_delete');
      db()
        .prepare(
          `DELETE FROM event_journal_entity_refs
            WHERE event_id = (
              SELECT event_id FROM event_journal_events
               WHERE stream_id = ? AND stream_revision = 4
            )`,
        )
        .run(campaignId);
      db()
        .prepare(
          `DELETE FROM event_journal_events
            WHERE stream_id = ? AND stream_revision = 4`,
        )
        .run(campaignId);
      expect(() => readSoloJournalState(db(), campaignId, 8)).toThrow(
        /Invalid solo campaign journal chain/,
      );
    } finally {
      db().exec('ROLLBACK TO sp_gap; RELEASE sp_gap');
    }
  });

  it('handles SQLite transaction rollback and fresh handle after DB reopen without stale reuse', () => {
    const campaignId = 'rollback-restart';
    const access = createHistory(campaignId, 6);
    const before = readSoloJournalState(db(), campaignId, 6);

    // Populate rev 7 inside a transaction, warm cache for rev 7, then rollback.
    try {
      db()
        .transaction(() => {
          const source = readSoloSource(db(), access);
          const body = source.record.body;
          saveSoloProgress(db(), access, source, {
            ...body,
            updatedAt: '2027-01-01T00:00:00.000Z',
            finances: {
              ...body.finances,
              balance: body.finances.balance + 777,
            },
          });
          const inTx = readSoloJournalState(db(), campaignId, 7);
          expect(inTx.journalState.balance).toBe(body.finances.balance + 777);
          throw new Error('FORCE_ROLLBACK');
        })
        .immediate();
    } catch (err) {
      if (!(err instanceof Error) || err.message !== 'FORCE_ROLLBACK')
        throw err;
    }

    expect(canonicalResult(readSoloJournalState(db(), campaignId, 6))).toBe(
      canonicalResult(before),
    );
    expect(() => readSoloJournalState(db(), campaignId, 7)).toThrow(
      /head disagrees/,
    );

    // Now commit a DIFFERENT rev 7 -> must reflect the newly committed value, never rolled-back value.
    db()
      .transaction(() => {
        const source = readSoloSource(db(), access);
        const body = source.record.body;
        saveSoloProgress(db(), access, source, {
          ...body,
          updatedAt: '2027-01-02T00:00:00.000Z',
          finances: { ...body.finances, balance: body.finances.balance + 123 },
        });
      })
      .immediate();
    const committedRev7 = readSoloJournalState(db(), campaignId, 7);
    expect(committedRev7.journalState.balance).toBe(
      before.journalState.balance + 123,
    );

    // Close and reopen DB (restart): new Database handle must NOT share cache with closed handle.
    reopen();
    const hydrateSpy = jest.spyOn(
      JournalSchemas.StoredEventSchema,
      'safeParse',
    );
    const afterReopen = readSoloJournalState(db(), campaignId, 7);
    expect(canonicalResult(afterReopen)).toBe(canonicalResult(committedRev7));
    expect(hydrateSpy).toHaveBeenCalledTimes(7);
  });

  it('always verifies dependent delta events freshly and refuses bad mid-stream delta digests even before a valid snapshot', () => {
    const campaignId = 'delta-verify';
    createSoloCampaign(makeDraft(campaignId), 'journal');
    const s1 = readSoloJournalState(db(), campaignId, 1).journalState;

    const d2: ICampaignEvent<'FundsChanged'> = {
      type: 'FundsChanged',
      campaignId,
      sequence: 1,
      ts: '2026-08-02T00:00:00.000Z',
      authorPlayerId: 'owner-1',
      scope: 'campaign',
      payload: { delta: 500, reason: 'salvage', balance: s1.balance + 500 },
    };
    const afterD2 = applyCampaignEvent(s1, d2);
    const d3: ICampaignEvent<'CampaignDayAdvanced'> = {
      type: 'CampaignDayAdvanced',
      campaignId,
      sequence: 2,
      ts: '2026-08-03T00:00:00.000Z',
      authorPlayerId: 'owner-1',
      scope: 'campaign',
      payload: { newDay: afterD2.day + 1 },
    };
    const afterD3 = applyCampaignEvent(afterD2, d3);
    const batch = toJournalBatch({
      campaignId,
      commandId: 'delta-batch-1',
      events: [d2, d3],
      expectedPostStateDigest: computeCampaignStateDigest(afterD3),
      intentFingerprint: 'delta-fp-1',
    });
    db()
      .transaction(() => {
        const res = new SQLiteEventJournal<ICampaignJournalEnvelope>(
          db(),
        ).appendInBorrowedTransaction(batch);
        if (res.kind !== 'committed') throw new Error(res.kind);
      })
      .immediate();

    // Cold read + warm read parity with baseRevision at snapshot, null-digest delta, and final delta
    for (const baseRev of [undefined, 1, 2, 3]) {
      const ref = referenceReadSoloJournalState(db(), campaignId, 3, baseRev);
      expect(
        canonicalResult(readSoloJournalState(db(), campaignId, 3, baseRev)),
      ).toBe(canonicalResult(ref));
    }

    // Warm read: S1 hits cache, but BOTH delta events (D2, D3) MUST still run full hydration/upcast verification!
    const expectedDelta = canonicalResult(
      referenceReadSoloJournalState(db(), campaignId, 3, 2),
    );
    const hydrateSpy = jest.spyOn(
      JournalSchemas.StoredEventSchema,
      'safeParse',
    );
    const upcastSpy = jest.spyOn(ReplaySchemaRegistry.prototype, 'upcast');
    const warmDelta = readSoloJournalState(db(), campaignId, 3, 2);
    expect(canonicalResult(warmDelta)).toBe(expectedDelta);
    expect(hydrateSpy).toHaveBeenCalledTimes(2);
    expect(upcastSpy).toHaveBeenCalledTimes(2);
    hydrateSpy.mockRestore();
    upcastSpy.mockRestore();

    // Append a delta with WRONG expectedPostStateDigest (valid eventDigest!), followed by a VALID snapshot S5!
    const badD4: ICampaignEvent<'CampaignDayAdvanced'> = {
      type: 'CampaignDayAdvanced',
      campaignId,
      sequence: 3,
      ts: '2026-08-04T00:00:00.000Z',
      authorPlayerId: 'owner-1',
      scope: 'campaign',
      payload: { newDay: afterD3.day + 1 },
    };
    const afterD4 = applyCampaignEvent(afterD3, badD4);
    const snap5: ICampaignEvent<'CampaignSnapshotPublished'> = {
      type: 'CampaignSnapshotPublished',
      campaignId,
      sequence: 4,
      ts: '2026-08-05T00:00:00.000Z',
      authorPlayerId: 'owner-1',
      scope: 'campaign',
      payload: { state: afterD4, revision: 4 },
    };
    db()
      .transaction(() => {
        const j = new SQLiteEventJournal<ICampaignJournalEnvelope>(db());
        const r1 = j.appendInBorrowedTransaction(
          toJournalBatch({
            campaignId,
            commandId: 'bad-delta-4',
            events: [badD4],
            expectedPostStateDigest: '0'.repeat(64),
          }),
        );
        if (r1.kind !== 'committed') throw new Error(r1.kind);
        const r2 = j.appendInBorrowedTransaction(
          toJournalBatch({
            campaignId,
            commandId: 'snap-5',
            events: [snap5],
            expectedPostStateDigest: computeCampaignStateDigest(afterD4),
          }),
        );
        if (r2.kind !== 'committed') throw new Error(r2.kind);
      })
      .immediate();

    // Even though S5 is valid, bad mid-stream D4 MUST be caught and rejected!
    expect(() => readSoloJournalState(db(), campaignId, 5)).toThrow(
      /projection failed its digest/,
    );
  });

  it('returns detached objects immune to caller mutation across calls and between journalState and journalBase', () => {
    const campaignId = 'detached-return';
    createHistory(campaignId, 4);

    // Warm cache first
    const baseline = canonicalResult(
      readSoloJournalState(db(), campaignId, 4, 4),
    );
    const first = readSoloJournalState(db(), campaignId, 4, 4);

    // Mutate journalState aggressively (top-level and nested)
    (first.journalState as { balance: number }).balance = -999999;
    (
      first.journalState.houseRules as {
        overrides: Record<string, unknown>;
      }
    ).overrides.rangedPenaltyPerWound = 99;

    // journalBase from the same call at baseRevision === revision must remain detached!
    expect(first.journalBase?.balance).not.toBe(-999999);
    expect(
      first.journalBase?.houseRules?.overrides.rangedPenaltyPerWound,
    ).not.toBe(99);

    // Subsequent warm read must be completely unaffected
    const second = readSoloJournalState(db(), campaignId, 4, 4);
    expect(canonicalResult(second)).toBe(baseline);
  });

  it('handles multi-page streams (>500 revisions) with exact ordering, paging and baseRevision', () => {
    const campaignId = 'multipage-505';
    createSoloCampaign(makeDraft(campaignId), 'journal');
    const genesis = readSoloJournalState(db(), campaignId, 1).journalState;

    // Append 504 valid solo snapshots directly in one transaction (total 505 > 500 page size).
    const totalRevisions = EVENT_JOURNAL_MAX_PAGE_SIZE + 5;
    db()
      .transaction(() => {
        const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(db());
        for (let rev = 2; rev <= totalRevisions; rev += 1) {
          const nextState: ICampaignAuthoritativeState = {
            ...genesis,
            day: genesis.day + rev,
            balance: genesis.balance + rev * 10,
          };
          const event: ICampaignEvent<'CampaignSnapshotPublished'> = {
            type: 'CampaignSnapshotPublished',
            campaignId,
            sequence: rev - 1,
            ts: new Date(
              Date.parse('2026-08-01T00:00:00.000Z') + rev * 1000,
            ).toISOString(),
            authorPlayerId: 'owner-1',
            scope: 'campaign',
            payload: { state: nextState, revision: rev - 1 },
          };
          const res = journal.appendInBorrowedTransaction(
            toJournalBatch({
              campaignId,
              commandId: `mp-${rev}`,
              events: [event],
              expectedPostStateDigest: computeCampaignStateDigest(nextState),
            }),
          );
          if (res.kind !== 'committed') throw new Error(res.kind);
        }
      })
      .immediate();

    const acrossPages = readSoloJournalState(
      db(),
      campaignId,
      totalRevisions,
      EVENT_JOURNAL_MAX_PAGE_SIZE,
    );
    expect(acrossPages.journalState.day).toBe(genesis.day + totalRevisions);
    expect(acrossPages.journalBase?.day).toBe(
      genesis.day + EVENT_JOURNAL_MAX_PAGE_SIZE,
    );
    const secondPageBase = readSoloJournalState(
      db(),
      campaignId,
      totalRevisions,
      EVENT_JOURNAL_MAX_PAGE_SIZE + 2,
    );
    expect(secondPageBase.journalBase?.day).toBe(
      genesis.day + EVENT_JOURNAL_MAX_PAGE_SIZE + 2,
    );
    expect(secondPageBase.journalState.balance).toBe(
      genesis.balance + totalRevisions * 10,
    );
  });

  function populateSnapshotStream(campaignId: string, totalRevisions: number) {
    createSoloCampaign(makeDraft(campaignId), 'journal');
    const genesis = readSoloJournalState(db(), campaignId, 1).journalState;
    if (totalRevisions <= 1) return genesis;
    db()
      .transaction(() => {
        const journal = new SQLiteEventJournal<ICampaignJournalEnvelope>(db());
        for (let rev = 2; rev <= totalRevisions; rev += 1) {
          const nextState: ICampaignAuthoritativeState = {
            ...genesis,
            day: genesis.day + rev,
            balance: genesis.balance + rev * 10,
          };
          const event: ICampaignEvent<'CampaignSnapshotPublished'> = {
            type: 'CampaignSnapshotPublished',
            campaignId,
            sequence: rev - 1,
            ts: new Date(
              Date.parse('2026-08-01T00:00:00.000Z') + rev * 1000,
            ).toISOString(),
            authorPlayerId: 'owner-1',
            scope: 'campaign',
            payload: { state: nextState, revision: rev - 1 },
          };
          const res = journal.appendInBorrowedTransaction(
            toJournalBatch({
              campaignId,
              commandId: `${campaignId}-snap-${rev}`,
              events: [event],
              expectedPostStateDigest: computeCampaignStateDigest(nextState),
            }),
          );
          if (res.kind !== 'committed') throw new Error(res.kind);
        }
      })
      .immediate();
    return genesis;
  }

  it('prevents the 0%-hit cliff at 513 and 520 revisions (>512 capacity) across 500-row pages with exact parity', () => {
    for (const totalRevisions of [513, 520]) {
      reopen();
      const campaignId = `scan-cliff-${totalRevisions}`;
      populateSnapshotStream(campaignId, totalRevisions);

      // Reopen for a fresh per-db cache handle before measuring cold + warm scans
      reopen();
      const cache = getSoloSnapshotProofCache(db());
      const refPage1 = referenceReadSoloJournalState(
        db(),
        campaignId,
        totalRevisions,
        EVENT_JOURNAL_MAX_PAGE_SIZE,
      );
      const refPage2 = referenceReadSoloJournalState(
        db(),
        campaignId,
        totalRevisions,
        totalRevisions - 1,
      );

      // Pass 1: cold populate
      const cold = readSoloJournalState(
        db(),
        campaignId,
        totalRevisions,
        EVENT_JOURNAL_MAX_PAGE_SIZE,
      );
      expect(canonicalResult(cold)).toBe(canonicalResult(refPage1));
      expect(cache.stats().size).toBeLessThanOrEqual(
        SOLO_PROOF_CACHE_MAX_ENTRIES,
      );

      // Passes 2-4: must NOT suffer the pure-LRU 0%-hit cliff
      const hydrateSpy = jest.spyOn(
        JournalSchemas.StoredEventSchema,
        'safeParse',
      );
      const upcastSpy = jest.spyOn(ReplaySchemaRegistry.prototype, 'upcast');
      for (let pass = 2; pass <= 4; pass += 1) {
        hydrateSpy.mockClear();
        upcastSpy.mockClear();
        const before = cache.stats();
        const warm = readSoloJournalState(
          db(),
          campaignId,
          totalRevisions,
          totalRevisions - 1,
        );
        const after = cache.stats();
        const hits = after.hits - before.hits;
        const misses = after.misses - before.misses;

        expect(canonicalResult(warm)).toBe(canonicalResult(refPage2));
        expect(after.size).toBeLessThanOrEqual(SOLO_PROOF_CACHE_MAX_ENTRIES);
        expect(hits / totalRevisions).toBeGreaterThanOrEqual(0.9);
        expect(misses).toBeLessThanOrEqual(Math.ceil(totalRevisions * 0.1));
        expect(hydrateSpy).toHaveBeenCalledTimes(misses);
        expect(upcastSpy).toHaveBeenCalledTimes(misses);
      }
      hydrateSpy.mockRestore();
      upcastSpy.mockRestore();
    }
  });

  it('prevents the 0%-hit cliff across two alternating 260-revision campaigns (>512 total) with exact parity', () => {
    const revA = 260;
    const revB = 260;
    const totalRevisions = revA + revB;
    populateSnapshotStream('alt-camp-A', revA);
    populateSnapshotStream('alt-camp-B', revB);

    // Reopen for a fresh per-db cache handle
    reopen();
    const cache = getSoloSnapshotProofCache(db());
    const refA = referenceReadSoloJournalState(db(), 'alt-camp-A', revA, 130);
    const refB = referenceReadSoloJournalState(db(), 'alt-camp-B', revB, 130);

    // Cold populate A then B
    expect(
      canonicalResult(readSoloJournalState(db(), 'alt-camp-A', revA, 130)),
    ).toBe(canonicalResult(refA));
    expect(
      canonicalResult(readSoloJournalState(db(), 'alt-camp-B', revB, 130)),
    ).toBe(canonicalResult(refB));
    expect(cache.stats().size).toBeLessThanOrEqual(
      SOLO_PROOF_CACHE_MAX_ENTRIES,
    );

    // Repeated alternating reads must sustain >= 90% hits instead of pure-LRU 0%
    const hydrateSpy = jest.spyOn(
      JournalSchemas.StoredEventSchema,
      'safeParse',
    );
    for (let round = 1; round <= 3; round += 1) {
      hydrateSpy.mockClear();
      const before = cache.stats();
      const actualA = readSoloJournalState(db(), 'alt-camp-A', revA, 130);
      const actualB = readSoloJournalState(db(), 'alt-camp-B', revB, 130);
      const after = cache.stats();
      const hits = after.hits - before.hits;
      const misses = after.misses - before.misses;

      expect(canonicalResult(actualA)).toBe(canonicalResult(refA));
      expect(canonicalResult(actualB)).toBe(canonicalResult(refB));
      expect(after.size).toBeLessThanOrEqual(SOLO_PROOF_CACHE_MAX_ENTRIES);
      expect(hits / totalRevisions).toBeGreaterThanOrEqual(0.9);
      expect(hydrateSpy).toHaveBeenCalledTimes(misses);
    }
    hydrateSpy.mockRestore();
  });

  it('retains hot campaign proofs across a one-off 520-revision scan and allows turnover after a campaign switch', () => {
    populateSnapshotStream('hot-200', 200);
    populateSnapshotStream('one-off-520', 520);
    populateSnapshotStream('switch-300', 300);

    // Reopen for fresh per-db cache
    reopen();
    const cache = getSoloSnapshotProofCache(db());

    // Heat hot-200 (3 reads)
    for (let i = 0; i < 3; i += 1) {
      readSoloJournalState(db(), 'hot-200', 200);
    }
    // Run one-off scan of one-off-520 (>512 capacity)
    readSoloJournalState(db(), 'one-off-520', 520);

    // Re-read hot-200: frequent proofs must survive the one-off scan
    const beforePollutionCheck = cache.stats();
    readSoloJournalState(db(), 'hot-200', 200);
    const afterPollutionCheck = cache.stats();
    const retainedHits = afterPollutionCheck.hits - beforePollutionCheck.hits;
    expect(retainedHits / 200).toBeGreaterThanOrEqual(0.9);
    expect(afterPollutionCheck.size).toBeLessThanOrEqual(
      SOLO_PROOF_CACHE_MAX_ENTRIES,
    );

    // Switch permanently between two 300-rev streams (600 > 512 total) to prove eviction turnover.
    populateSnapshotStream('old-hot-300', 300);
    reopen();
    const switchCache = getSoloSnapshotProofCache(db());
    for (let i = 0; i < 15; i += 1) {
      readSoloJournalState(db(), 'old-hot-300', 300);
    }
    let peakHitRate = 0;
    for (let pass = 1; pass <= 20; pass += 1) {
      const b = switchCache.stats();
      readSoloJournalState(db(), 'switch-300', 300);
      const a = switchCache.stats();
      peakHitRate = Math.max(peakHitRate, (a.hits - b.hits) / 300);
      expect(a.size).toBeLessThanOrEqual(SOLO_PROOF_CACHE_MAX_ENTRIES);
    }
    expect(peakHitRate).toBeGreaterThanOrEqual(0.95);
  });

  it('turns over cleanly in real SQLite on full 512->512 and full 512->520 campaign switches with exact parity', () => {
    populateSnapshotStream('sql-full-old', 512);
    populateSnapshotStream('sql-full-new', 512);
    populateSnapshotStream('sql-over-new', 520);

    // 1. Full-to-full 512 -> 512 switch
    reopen();
    const cacheA = getSoloSnapshotProofCache(db());
    const refNew512 = referenceReadSoloJournalState(
      db(),
      'sql-full-new',
      512,
      256,
    );
    for (let p = 0; p < 15; p += 1) {
      readSoloJournalState(db(), 'sql-full-old', 512);
    }
    let lastRate512 = 0;
    for (let p = 1; p <= 8; p += 1) {
      const b = cacheA.stats();
      const res = readSoloJournalState(db(), 'sql-full-new', 512, 256);
      const a = cacheA.stats();
      if (p === 8) {
        expect(canonicalResult(res)).toBe(canonicalResult(refNew512));
      }
      expect(a.size).toBeLessThanOrEqual(SOLO_PROOF_CACHE_MAX_ENTRIES);
      expect(cacheA.auxiliaryKeyCount()).toBeLessThanOrEqual(
        cacheA.maxAuxiliaryKeys,
      );
      lastRate512 = (a.hits - b.hits) / 512;
    }
    expect(lastRate512).toBeGreaterThanOrEqual(0.95);

    // 2. Full-to-oversize 512 -> 520 switch
    reopen();
    const cacheB = getSoloSnapshotProofCache(db());
    const refNew520 = referenceReadSoloJournalState(
      db(),
      'sql-over-new',
      520,
      500,
    );
    for (let p = 0; p < 15; p += 1) {
      readSoloJournalState(db(), 'sql-full-old', 512);
    }
    let lastRate520 = 0;
    for (let p = 1; p <= 8; p += 1) {
      const b = cacheB.stats();
      const res = readSoloJournalState(db(), 'sql-over-new', 520, 500);
      const a = cacheB.stats();
      if (p === 8) {
        expect(canonicalResult(res)).toBe(canonicalResult(refNew520));
      }
      expect(a.size).toBeLessThanOrEqual(SOLO_PROOF_CACHE_MAX_ENTRIES);
      expect(cacheB.auxiliaryKeyCount()).toBeLessThanOrEqual(
        cacheB.maxAuxiliaryKeys,
      );
      lastRate520 = (a.hits - b.hits) / 520;
    }
    expect(lastRate520).toBeGreaterThanOrEqual(0.95);
  });
});
