/**
 * HTTP lineage rows for timeline + export (seam 18.1).
 *
 * Reuses the seated-match harness shape of matchHistoryExportRoute.test
 * but seeds one activated candidate on streamType `match` so both
 * routes read the same lineage block.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IAffectedArtifact } from '@/lib/events/journal/EventHistoryArtifactTypes';

import exportHandler from '@/api-routes/matchHistoryExportRoute';
import timelineHandler, {
  type IMatchHistoryTimelineBody,
} from '@/api-routes/matchHistoryTimelineRoute';
import { viewerProjectionHash } from '@/lib/campaign/sync/campaignViewerProjection';
import { activateCandidateBranch } from '@/lib/events/journal/EventHistoryActivation';
import { SQLiteEventHistoryArtifactManifestStore } from '@/lib/events/journal/EventHistoryArtifactManifest';
import { _branchCreationSeamForTests } from '@/lib/events/journal/EventHistoryBranchContract';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '@/lib/multiplayer/server/getDefaultMatchStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import type { IRecordedAnswer } from '../../__tests__/api/nextApiMocks';

import {
  type IHolder,
  mintMatchHolder,
} from '../../__tests__/api/holders.test-helpers';
import {
  activeMatchMeta,
  bearerRequest,
} from '../../__tests__/api/matchFixtures.test-helpers';

const MATCH_ID = 'match-history-lineage-http';
const STREAM_TYPE = 'match';
const AT = '2026-09-02T00:00:00.000Z';
const DIGEST = 'a'.repeat(64);
const REASON = 'authorized rewind to turn 2';
const BASE_REVISION = 2;

/** The captured body as the timeline route types it; export holds these too. */
function timelineBodyOf(body: unknown): IMatchHistoryTimelineBody {
  return body as IMatchHistoryTimelineBody;
}

describe('GET /api/matches/:id/timeline and /export lineage', () => {
  let dir: string;
  let store: DurableMatchStore;
  let host: IHolder;
  let player: IHolder;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'match-history-lineage-http-'));
    resetSQLiteService();
    getSQLiteService({ path: path.join(dir, 'history.db') }).initialize();
    host = await mintHolder('host');
    player = await mintHolder('player');
    store = new DurableMatchStore({ path: ':memory:' });
    _setDefaultMatchStoreForTests(store);
    await store.createMatch(activeMatchMeta(MATCH_ID, host, player, AT));
    seedActivatedLineage();
  });

  afterEach(async () => {
    store.close();
    _resetDefaultMatchStore();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  /** A match-scoped bearer of a new identity. */
  const mintHolder = (name: string) => mintMatchHolder(name, MATCH_ID);

  function seedActivatedLineage(): void {
    const db = getSQLiteService().getDatabase();
    const stream = { streamType: STREAM_TYPE, streamId: MATCH_ID };
    db.prepare(
      `INSERT INTO event_journal_stream_heads
         (stream_type, stream_id, branch_id, stream_revision, event_digest)
       VALUES (?, ?, 'root', 4, ?)`,
    ).run(STREAM_TYPE, MATCH_ID, DIGEST);
    const branches = new SQLiteEventHistoryBranchStore(
      db,
      _branchCreationSeamForTests(),
    );
    expect(branches.backfillGenesisBranches()).toBe(1);
    branches.createBranch({
      ...stream,
      branchId: 'candidate-1',
      parentBranchId: 'root',
      ancestorDepth: 1,
      baseRevision: BASE_REVISION,
      baseEventId: 'event-2',
      baseDigest: 'b'.repeat(64),
      status: 'building',
      createdBy: 'host-1',
      reason: 'correction-rebuild',
      createdAt: AT,
    });
    const artifacts: readonly IAffectedArtifact[] = [
      {
        artifactKind: 'projection',
        artifactId: player.playerId,
        sourceRevision: 2,
      },
      { artifactKind: 'checkpoint', artifactId: 'ckpt-3', sourceRevision: 3 },
    ];
    const manifests = new SQLiteEventHistoryArtifactManifestStore(db);
    manifests.sealArtifactManifest(stream, 'candidate-1', artifacts, AT);
    const leases = new SQLiteEventHistoryCorrectionLeaseStore(db, branches, {
      nowMs: () => 1_000_000,
    });
    const lease = leases.acquireCorrectionLease({
      ...stream,
      owner: 'host-1',
      actor: 'gm-1',
      reason: REASON,
      ttlMs: 30_000,
      expectedBranchId: 'root',
      expectedRevision: 4,
      expectedDigest: DIGEST,
      expectedGeneration: 1,
    });
    activateCandidateBranch(db, branches, leases, manifests, {
      stream,
      candidateBranchId: 'candidate-1',
      held: {
        leaseId: lease.leaseId,
        owner: lease.owner,
        fencingEpoch: lease.fencingEpoch,
      },
      reason: REASON,
      activatedAt: AT,
    });
  }

  async function getTimeline(wire: string): Promise<IRecordedAnswer> {
    const { req, res, result } = bearerRequest({ id: MATCH_ID }, wire);
    await timelineHandler(req, res);
    return result;
  }

  async function getExport(wire: string): Promise<IRecordedAnswer> {
    const { req, res, result } = bearerRequest(
      { id: MATCH_ID, streamType: STREAM_TYPE },
      wire,
    );
    await exportHandler(req, res);
    return result;
  }

  it('timeline body carries lineage and timelineDigest ignores it', async () => {
    const result = await getTimeline(host.wire);
    expect(result.statusCode).toBe(200);
    const body = timelineBodyOf(result.body);
    const digest = body.timelineDigest;
    expect(digest).toBe(viewerProjectionHash(body.timeline));
    const transition = body.lineage.transitions[0];
    if (transition === undefined || !('reason' in transition)) {
      throw new Error('expected a GM lineage transition');
    }
    expect(transition.reason).toBe(REASON);
  });

  it('export body carries the same lineage as the timeline body for the same viewer', async () => {
    const timeline = await getTimeline(host.wire);
    const exported = await getExport(host.wire);
    expect(timeline.statusCode).toBe(200);
    expect(exported.statusCode).toBe(200);
    expect(timelineBodyOf(exported.body).lineage).toEqual(
      timelineBodyOf(timeline.body).lineage,
    );
  });

  it('player bearer lineage has no reason key while the GM lineage does', async () => {
    const gm = timelineBodyOf((await getTimeline(host.wire)).body).lineage;
    const guest = timelineBodyOf((await getTimeline(player.wire)).body).lineage;
    expect(gm.transitions).toHaveLength(1);
    expect(guest.transitions).toHaveLength(1);
    expect('reason' in (gm.transitions[0] ?? {})).toBe(true);
    expect('reason' in (guest.transitions[0] ?? {})).toBe(false);
  });
});
