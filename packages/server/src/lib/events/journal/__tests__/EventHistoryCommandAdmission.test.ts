import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import {
  REBUILD_RETRY_ACTION,
  readRebuildRefusal,
} from '@/lib/events/journal/EventHistoryCommandAdmission';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import { SQLiteService } from '@/services/persistence/SQLiteService';

const HEAD_DIGEST = 'c'.repeat(64);
const STREAM = { streamType: 'match', streamId: 'stream-1' } as const;
const HEAD_REVISION = 4;
const TTL_MS = 30_000;

describe('readRebuildRefusal', () => {
  let dir: string;
  let service: SQLiteService;
  let db: Database.Database;
  let now: number;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'command-admission-'));
    now = 1_000_000;
    service = new SQLiteService({ path: path.join(dir, 'admission.db') });
    service.initialize();
    db = service.getDatabase();
    db.prepare(
      `INSERT INTO event_journal_stream_heads
         (stream_type, stream_id, branch_id, stream_revision, event_digest)
       VALUES ('match', 'stream-1', 'root', ?, ?)`,
    ).run(HEAD_REVISION, HEAD_DIGEST);
    branches().backfillGenesisBranches();
  });

  afterEach(async () => {
    service.close();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function branches(): SQLiteEventHistoryBranchStore {
    return new SQLiteEventHistoryBranchStore(db);
  }

  function leases(): SQLiteEventHistoryCorrectionLeaseStore {
    return new SQLiteEventHistoryCorrectionLeaseStore(db, branches(), {
      nowMs: () => now,
    });
  }

  function acquire(owner = 'host-1'): { leaseId: string; epoch: number } {
    const lease = leases().acquireCorrectionLease({
      ...STREAM,
      owner,
      actor: 'gm-1',
      reason: 'authorized rewind to turn 3',
      ttlMs: TTL_MS,
      expectedBranchId: 'root',
      expectedRevision: HEAD_REVISION,
      expectedDigest: HEAD_DIGEST,
      expectedGeneration: 1,
    });
    return { leaseId: lease.leaseId, epoch: lease.fencingEpoch };
  }

  function refusal(): ReturnType<typeof readRebuildRefusal> {
    return readRebuildRefusal(branches(), leases(), STREAM, HEAD_REVISION);
  }

  /** Every durable row a refused command must not have touched. */
  function storageCensus(): Record<string, number> {
    const count = (table: string): number =>
      (
        db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as {
          readonly n: number;
        }
      ).n;
    return {
      events: count('event_journal_events'),
      branches: count('event_history_branches'),
      heads: count('event_history_effective_heads'),
      supersessions: count('event_history_supersessions'),
      leases: count('event_history_correction_leases'),
    };
  }

  it('refuses with PROJECTION_REBUILDING while a live lease rebuilds, naming the lease, owner, and epoch', () => {
    expect(refusal()).toBe(null);
    const { leaseId, epoch } = acquire();

    expect(refusal()).toEqual({
      kind: 'rebuilding',
      code: 'PROJECTION_REBUILDING',
      retryable: true,
      leaseId,
      owner: 'host-1',
      fencingEpoch: epoch,
      activeHead: {
        branchId: 'root',
        revision: HEAD_REVISION,
        effectiveGeneration: 1,
      },
      action: REBUILD_RETRY_ACTION,
    });
  });

  it('refuses synchronously and queues nothing - the stream carries no trace of the refused commands', () => {
    acquire();
    const before = storageCensus();

    // Ten commands arrive mid-rebuild. Each gets its answer on the spot:
    // the verdict is the RETURN VALUE, so there is no handle a caller
    // could be holding while a queue drains later.
    const verdicts = Array.from({ length: 10 }, () => refusal());
    expect(verdicts.every((verdict) => verdict?.kind === 'rebuilding')).toBe(
      true,
    );
    // Not a thenable. A gate that handed back something to await would be
    // an invisible queue wearing a return type: the caller would block,
    // believing it had been accepted, until the rebuild finished.
    expect(
      verdicts.every(
        (verdict) =>
          typeof (verdict as { then?: unknown }).then === 'undefined',
      ),
    ).toBe(true);
    expect(storageCensus()).toEqual(before);

    // The lease lapses and the stream reopens. If any of the ten had been
    // parked, this is where it would surface - as an appended event, a
    // branch, or a lease row. Nothing does.
    now += TTL_MS;
    expect(refusal()).toBe(null);
    expect(storageCensus()).toEqual(before);
  });

  it('admits again the moment the lease expires, without a write to release it', () => {
    acquire();
    const before = storageCensus();
    expect(refusal()?.kind).toBe('rebuilding');

    now += TTL_MS;
    expect(refusal()).toBe(null);
    // Release is by the clock, not by a write: no reaper ran, so the row
    // is still storage-`active`. A write-based release could fail and
    // leave the stream blocked forever; this one cannot fail.
    expect(storageCensus()).toEqual(before);
    expect(leases().readActiveLease(STREAM)?.state).toBe('active');
    expect(leases().readLiveLease(STREAM)).toBeNull();
  });

  it('moves the rebuild to the new epoch after a takeover and stops naming the old owner', () => {
    const first = acquire('host-1');
    now += TTL_MS;
    const second = acquire('host-2');

    expect(second.epoch).toBe(first.epoch + 1);
    expect(refusal()).toMatchObject({
      kind: 'rebuilding',
      leaseId: second.leaseId,
      owner: 'host-2',
      fencingEpoch: second.epoch,
    });
  });
});
