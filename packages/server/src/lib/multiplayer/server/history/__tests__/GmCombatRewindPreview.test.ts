/**
 * The GM's rewind preview answers, and changes nothing: every history table is
 * counted around it, and its answer is compared with the sealing path's.
 */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IViewerProjectionProbe } from '@/lib/events/journal/EventHistoryImpactDerivation';
import type { IGmAuthorityContext } from '@/types/interventions';

import { campaignBranchSegmentReader } from '@/lib/campaign/rebuild/campaignBranchSegmentReader';
import { checkpointStreamKey } from '@/lib/events/checkpoints/BranchCheckpointCache';
import { deriveAndSealCandidateImpact } from '@/lib/events/journal/EventHistoryImpactDerivation';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import {
  previewGmCombatRewind,
  type IGmCombatRewindPreviewDeps,
} from '../GmCombatRewindPreview';
import {
  AT,
  gmAuthority,
  HEAD_REVISION,
  MATCH_ID,
  type ProbePayload,
  projector,
  REGISTRY,
  rewindStores,
  STREAM,
  TARGET_REVISION,
  TTL_MS,
  VIEWERS,
} from './rewind.test-helpers';
import { recordCampaignReceipt } from './rewindReceipt.test-helpers';

const CHECKPOINT_ABOVE_TARGET = 'checkpoint-above';
const CHECKPOINT_AT_TARGET = 'checkpoint-at-base';

/**
 * A viewer sees the events its allowance covers. `player-1` only ever
 * saw the first two, so a rewind to revision 2 cannot change its view -
 * which is what makes "changed viewers" a real subset rather than
 * everybody.
 */
const VIEWER_CEILING: Readonly<Record<string, number>> = {
  gm: Number.MAX_SAFE_INTEGER,
  'player-1': TARGET_REVISION,
  'player-2': Number.MAX_SAFE_INTEGER,
};

describe('previewGmCombatRewind', () => {
  let dir: string;
  let db: Database.Database;
  let probeCalls: string[];
  const { branches, journal, seedJournal, headDigest } = rewindStores(() => db);

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'rewind-preview-'));
    resetSQLiteService();
    const service = getSQLiteService({ path: path.join(dir, 'rewind.db') });
    service.initialize();
    db = service.getDatabase();
    probeCalls = [];
    await seedJournal();
    seedCheckpoints();
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  /** Records every call so a refused preview can be proven silent. */
  function probe(): IViewerProjectionProbe {
    return {
      digest: (viewerId, events) => {
        probeCalls.push(viewerId);
        return events
          .filter((event) => event.streamRevision <= VIEWER_CEILING[viewerId])
          .map((event) => `${event.eventId}:${event.eventDigest}`)
          .join('|');
      },
    };
  }

  /**
   * Two checkpoints that straddle the target: one recorded ABOVE it, and
   * one recorded AT it. Both must exist for the boundary to be provable -
   * with only the first, a preview that read checkpoints from the wrong
   * revision would still look right, and with only the second there is
   * nothing to stale.
   */
  function seedCheckpoints(): void {
    const insert = db.prepare(
      `INSERT INTO replay_checkpoints
         (checkpoint_id, stream_id, branch_id, revision,
          schema_pipeline_fingerprint, projector_id, projector_version,
          source_tail_digest, state_digest, state_json, recorded_at)
       VALUES (?, ?, 'root', ?, ?, 'rewind.probe', 1, ?, ?, '{}', ?)`,
    );
    for (const [id, revision] of [
      [CHECKPOINT_ABOVE_TARGET, TARGET_REVISION + 1],
      [CHECKPOINT_AT_TARGET, TARGET_REVISION],
    ] as const) {
      insert.run(
        id,
        checkpointStreamKey(STREAM),
        revision,
        'e'.repeat(64),
        'f'.repeat(64),
        '9'.repeat(64),
        AT,
      );
    }
  }

  function deps(
    overrides: Partial<IGmCombatRewindPreviewDeps> = {},
  ): IGmCombatRewindPreviewDeps {
    return {
      db,
      branches: branches(),
      reader: campaignBranchSegmentReader<ProbePayload>(journal()),
      priorHeadRevision: HEAD_REVISION,
      viewerIds: [...VIEWERS],
      probe: probe(),
      readOutcomeId: async () => null,
      isMatchCompleted: async () => false,
      hostRefusal: async () => null,
      ...overrides,
    };
  }

  function request(targetRevision = TARGET_REVISION) {
    return {
      matchId: MATCH_ID,
      targetRevision,
      expectedBranchId: 'root',
      expectedRevision: HEAD_REVISION,
      expectedDigest: headDigest(HEAD_REVISION),
      expectedGeneration: 1,
    };
  }

  /** Every durable row a preview must not have touched. */
  function census(): Record<string, number> {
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
      manifests: count('event_history_artifact_manifests'),
      manifestEntries: count('event_history_artifact_manifest_entries'),
      checkpoints: count('replay_checkpoints'),
    };
  }

  it('answers the GM without writing anything', async () => {
    const before = census();

    const result = await previewGmCombatRewind(
      deps(),
      gmAuthority(),
      request(),
    );

    expect(result.kind).toBe('preview');
    if (result.kind !== 'preview') return;
    expect([...result.changedViewerIds].sort()).toEqual(['gm', 'player-2']);
    expect(result.targetRevision).toBe(TARGET_REVISION);
    expect(result.priorHead.branchId).toBe('root');
    expect(census()).toEqual(before);
  });

  it('stales only the checkpoints recorded above the target', async () => {
    const result = await previewGmCombatRewind(
      deps(),
      gmAuthority(),
      request(),
    );

    expect(result.kind).toBe('preview');
    if (result.kind !== 'preview') return;
    const checkpoints = result.entries
      .filter((entry) => entry.artifactKind === 'checkpoint')
      .map((entry) => ({
        artifactId: entry.artifactId,
        sourceRevision: entry.sourceRevision,
      }));
    // A checkpoint AT the target describes history the truncation keeps.
    expect(checkpoints).toEqual([
      {
        artifactId: CHECKPOINT_ABOVE_TARGET,
        sourceRevision: TARGET_REVISION + 1,
      },
    ]);
  });

  it('reports exactly what sealing the same truncation would report', async () => {
    const preview = await previewGmCombatRewind(
      deps(),
      gmAuthority(),
      request(),
    );
    expect(preview.kind).toBe('preview');
    if (preview.kind !== 'preview') return;

    // A candidate based at the target adds no events of its own, so sealing it
    // reads the same truncated history the preview read.
    db.prepare(
      `INSERT INTO event_history_branches
         (stream_type, stream_id, branch_id, parent_branch_id, ancestor_depth,
          base_revision, base_event_id, base_digest, status, created_by,
          reason, created_at)
       VALUES ('match', ?, 'candidate-1', 'root', 1, ?, ?, ?, 'building',
               'host-1', 'correction-rebuild:lease:1:rewind to turn 2', ?)`,
    ).run(
      MATCH_ID,
      TARGET_REVISION,
      `event-${TARGET_REVISION}`,
      headDigest(TARGET_REVISION),
      AT,
    );
    const sealed = await deriveAndSealCandidateImpact(
      db,
      branches(),
      campaignBranchSegmentReader<ProbePayload>(journal()),
      {
        stream: STREAM,
        candidateBranchId: 'candidate-1',
        priorHeadRevision: HEAD_REVISION,
        viewerIds: [...VIEWERS],
        probe: probe(),
        derivedAt: AT,
        verification: { registry: REGISTRY, projector: projector() },
      },
    );

    // The preview is only worth showing if it is the same answer.
    expect(preview.changedViewerIds).toEqual(sealed.changedViewerIds);
    expect(preview.entries).toEqual(sealed.entries);
  });

  it('refuses a target inside an order and writes nothing', async () => {
    const before = census();

    const result = await previewGmCombatRewind(
      deps(),
      gmAuthority(),
      request(TARGET_REVISION + 1),
    );

    expect(result).toMatchObject({
      kind: 'refused',
      reason: 'rewind-target-inside-order',
    });
    expect(census()).toStrictEqual(before);
    expect(probeCalls).toEqual([]);
  });

  it('refuses revision 0, which the commit cannot activate', async () => {
    const before = census();

    const result = await previewGmCombatRewind(
      deps(),
      gmAuthority(),
      request(0),
    );

    expect(result).toMatchObject({
      kind: 'refused',
      reason: 'rewind-target-below-branch-base',
    });
    expect(census()).toStrictEqual(before);
    expect(probeCalls).toEqual([]);
  });

  it.each(['outcome-1', null])(
    'refuses a delivered result with outbox ID %s before any write',
    async (outcomeId) => {
      recordCampaignReceipt(db, outcomeId ?? MATCH_ID, AT);
      const before = census();
      const result = await previewGmCombatRewind(
        deps({ readOutcomeId: async () => outcomeId }),
        gmAuthority(),
        request(),
      );

      expect(result).toMatchObject({
        kind: 'refused',
        reason: 'campaign-receipt-delivered',
      });
      expect(census()).toStrictEqual(before);
    },
  );

  it('tells a non-GM nothing, and does not even ask the probe', async () => {
    const result = await previewGmCombatRewind(
      deps(),
      gmAuthority('player'),
      request(),
    );

    expect(result.kind).toBe('refused');
    if (result.kind !== 'refused') return;
    expect(result.reason).toBe('gm-role-required');
    expect(probeCalls).toEqual([]);
  });

  it('says a match with no authoritative history has none, and asks no probe', async () => {
    const unregistered = 'stream-unregistered';

    const result = await previewGmCombatRewind(deps(), gmAuthority(), {
      matchId: unregistered,
      targetRevision: 1,
      expectedBranchId: 'root',
      expectedRevision: 2,
      expectedDigest: 'e'.repeat(64),
      expectedGeneration: 1,
    });

    expect(result.kind).toBe('refused');
    if (result.kind !== 'refused') return;
    expect(result.reason).toBe('no-authoritative-history');
    // Nothing was derived to answer it.
    expect(probeCalls).toEqual([]);
  });

  it('refuses while another correction holds the lease', async () => {
    new SQLiteEventHistoryCorrectionLeaseStore(
      db,
      branches(),
    ).acquireCorrectionLease({
      ...STREAM,
      owner: 'host-1',
      actor: 'gm-2',
      reason: 'authorized rewind to turn 1',
      ttlMs: TTL_MS,
      expectedBranchId: 'root',
      expectedRevision: HEAD_REVISION,
      expectedDigest: headDigest(HEAD_REVISION),
      expectedGeneration: 1,
    });

    const result = await previewGmCombatRewind(
      deps(),
      gmAuthority(),
      request(),
    );

    expect(result.kind).toBe('refused');
    if (result.kind !== 'refused') return;
    expect(result.reason).toBe('PROJECTION_REBUILDING');
    expect(probeCalls).toEqual([]);
  });
});
