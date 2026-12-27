/**
 * The commit activates a checked candidate, or changes nothing. Real migrated
 * SQLite, journal and match store.
 */

import type Database from 'better-sqlite3';

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IBranchSegmentReader } from '@/lib/events/journal/EventHistoryBranchResolver';
import type { IProjectableBranchEvent } from '@/lib/events/journal/EventHistoryCandidateVerification';
import type { IViewerProjectionProbe } from '@/lib/events/journal/EventHistoryImpactDerivation';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { IGmAuthorityContext } from '@/types/interventions';

import { campaignBranchSegmentReader } from '@/lib/campaign/rebuild/campaignBranchSegmentReader';
import { SQLiteEventHistoryArtifactManifestStore } from '@/lib/events/journal/EventHistoryArtifactManifest';
import { createCorrectionCandidateBranch } from '@/lib/events/journal/EventHistoryCandidateBuild';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import {
  GameEventType,
  GamePhase,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  commitGmCombatRewind,
  type IGmCombatRewindCommitDeps,
  type IGmCombatRewindCommitRequest,
} from '../GmCombatRewindCommit';
import {
  AT,
  gmAuthority,
  HEAD_REVISION,
  type IProbeState,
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

const REASON = 'authorized rewind to turn 2';

describe('commitGmCombatRewind', () => {
  let dir: string;
  let db: Database.Database;
  let store: DurableMatchStore;
  const { branches, journal, seedJournal, headDigest } = rewindStores(() => db);

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'rewind-commit-'));
    resetSQLiteService();
    const service = getSQLiteService({ path: path.join(dir, 'rewind.db') });
    service.initialize();
    db = service.getDatabase();
    store = new DurableMatchStore({ path: ':memory:' });
    await seedJournal();
    await seedMatchStore();
  });

  afterEach(async () => {
    store.close();
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  function leases(): SQLiteEventHistoryCorrectionLeaseStore {
    return new SQLiteEventHistoryCorrectionLeaseStore(db, branches());
  }

  function manifests(): SQLiteEventHistoryArtifactManifestStore {
    return new SQLiteEventHistoryArtifactManifestStore(db);
  }

  function probe(): IViewerProjectionProbe {
    return {
      digest: (_viewerId, events) =>
        events
          .map((event) => `${event.eventId}:${event.eventDigest}`)
          .join('|'),
    };
  }

  function matchEvent(sequence: number): IGameEvent {
    return {
      id: `match-event-${sequence}`,
      gameId: MATCH_ID,
      sequence,
      timestamp: AT,
      type: GameEventType.PhaseChanged,
      turn: 1,
      phase: GamePhase.Movement,
      payload: {
        fromPhase: GamePhase.Initiative,
        toPhase: GamePhase.Movement,
      },
    };
  }

  async function seedMatchStore(): Promise<void> {
    const now = AT;
    await store.createMatch({
      matchId: MATCH_ID,
      hostPlayerId: 'gm-1',
      playerIds: ['gm-1', 'player-2'],
      sideAssignments: [
        { playerId: 'gm-1', side: 'player' },
        { playerId: 'player-2', side: 'opponent' },
      ],
      status: 'active',
      createdAt: now,
      updatedAt: now,
      config: { mapRadius: 4, turnLimit: 5 },
    });
    for (const sequence of [0, 1, 2, 3]) {
      await store.appendEvent(MATCH_ID, matchEvent(sequence));
    }
  }

  function deps(
    overrides: Partial<IGmCombatRewindCommitDeps<IProbeState>> = {},
  ): IGmCombatRewindCommitDeps<IProbeState> {
    return {
      db,
      branches: branches(),
      leases: leases(),
      manifests: manifests(),
      reader: campaignBranchSegmentReader<ProbePayload>(journal()),
      probe: probe(),
      readOutcomeId: async () => null,
      isMatchCompleted: async () => false,
      hostRefusal: async () => null,
      priorHeadRevision: HEAD_REVISION,
      viewerIds: [...VIEWERS],
      verification: { registry: REGISTRY, projector: projector() },
      owner: 'host-1',
      ttlMs: TTL_MS,
      nowIso: () => AT,
      ...overrides,
    };
  }

  function request(
    overrides: Partial<IGmCombatRewindCommitRequest> = {},
  ): IGmCombatRewindCommitRequest {
    return {
      matchId: MATCH_ID,
      targetRevision: TARGET_REVISION,
      expectedBranchId: 'root',
      expectedRevision: HEAD_REVISION,
      expectedDigest: headDigest(HEAD_REVISION),
      expectedGeneration: 1,
      actor: 'gm-1',
      reason: REASON,
      ...overrides,
    };
  }

  /** Full rows, not counts: a rewritten cell with the same count must fail. */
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
    };
  }

  function effectiveHead(): {
    readonly branchId: string;
    readonly generation: number;
  } {
    return db
      .prepare(
        `SELECT branch_id AS branchId, effective_generation AS generation
           FROM event_history_effective_heads
          WHERE stream_id = ?`,
      )
      .get(MATCH_ID) as {
      readonly branchId: string;
      readonly generation: number;
    };
  }

  function flappingReader(): IBranchSegmentReader<IProjectableBranchEvent> {
    const inner = campaignBranchSegmentReader<ProbePayload>(journal());
    let reads = 0;
    return {
      read: async (stream, segment) => {
        const events = await inner.read(stream, segment);
        reads += 1;
        if (reads === 1) return events;
        return events.map((event, index) =>
          index === 0 ? { ...event, eventDigest: 'c'.repeat(64) } : event,
        );
      },
    };
  }

  it('R1 commits a rewind and activates the candidate', async () => {
    const prior = effectiveHead();
    const result = await commitGmCombatRewind(deps(), gmAuthority(), request());

    expect(result.kind).toBe('committed');
    if (result.kind !== 'committed') return;
    expect(result.matchId).toBe(MATCH_ID);
    expect(result.priorBranchId).toBe('root');
    expect(result.effectiveGeneration).toBe(prior.generation + 1);
    expect(effectiveHead()).toEqual({
      branchId: result.activatedBranchId,
      generation: prior.generation + 1,
    });
    // Cut at the target, not the fenced head: a head-cut would advance
    // the generation while leaving every event in place.
    expect(
      branches().requireBranch(STREAM, result.activatedBranchId).baseRevision,
    ).toBe(TARGET_REVISION);
    expect(leases().readLiveLease(STREAM)).toBeNull();
  });

  it('refuses a target inside an order and writes nothing', async () => {
    const before = census();

    const result = await commitGmCombatRewind(
      deps(),
      gmAuthority(),
      request({ targetRevision: TARGET_REVISION + 1 }),
    );

    expect(result).toMatchObject({
      kind: 'refused',
      reason: 'rewind-target-inside-order',
    });
    expect(census()).toStrictEqual(before);
  });

  it.each(['outcome-1', null])(
    'refuses a delivered result with outbox ID %s before any write',
    async (outcomeId) => {
      recordCampaignReceipt(db, outcomeId ?? MATCH_ID, AT);
      const before = census();
      const result = await commitGmCombatRewind(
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

  it('R3 holds a live lease the shipped rebuild consult can see', async () => {
    const matchEventsBefore = (await store.getEvents(MATCH_ID)).length;
    const observed: Array<string | null> = [];
    const observe = (): void => {
      observed.push(store.readMatchStreamRebuild(MATCH_ID)?.code ?? null);
      observed.push(leases().readLiveLease(STREAM) === null ? null : 'live');
    };
    let boundaryReads = 0;

    const result = await commitGmCombatRewind(
      deps({
        // The clock is read right after the lease is taken, and the second
        // boundary read sits just before activation.
        nowIso: () => {
          observe();
          return AT;
        },
        readOutcomeId: async () => {
          if (++boundaryReads === 2) observe();
          return null;
        },
      }),
      gmAuthority(),
      request(),
    );

    expect(result.kind).toBe('committed');
    // Cannot interleave handleIntent inside this await; the probe reads
    // the same consult refuseDuringHistoryRebuild already watches.
    expect(observed).toEqual([
      'PROJECTION_REBUILDING',
      'live',
      'PROJECTION_REBUILDING',
      'live',
    ]);
    expect((await store.getEvents(MATCH_ID)).length).toBe(matchEventsBefore);
    expect(leases().readLiveLease(STREAM)).toBeNull();
  });

  it('R4 a failed verification activates nothing and reopens the stream', async () => {
    const prior = effectiveHead();

    const result = await commitGmCombatRewind(
      deps({ reader: flappingReader() }),
      gmAuthority(),
      request(),
    );

    expect(result).toEqual(
      expect.objectContaining({
        kind: 'refused',
        reason: 'candidate-verification-failed',
      }),
    );
    expect(effectiveHead()).toEqual(prior);
    expect(leases().readLiveLease(STREAM)).toBeNull();
    expect(
      db
        .prepare(`SELECT COUNT(*) AS n FROM event_history_supersessions`)
        .get() as { readonly n: number },
    ).toEqual({ n: 0 });
    const statuses = (
      db
        .prepare(
          `SELECT status FROM event_history_branches WHERE branch_id != 'root'`,
        )
        .all() as Array<{ readonly status: string }>
    ).map((row) => row.status);
    expect(statuses).toEqual(['blocked']);
  });

  describe('M-H4 failed and stranded candidates move to blocked', () => {
    function candidateStatuses(): Array<{
      readonly branchId: string;
      readonly status: string;
    }> {
      return branches()
        .listBranches(STREAM)
        .filter((branch) => branch.branchId !== 'root')
        .map(({ branchId, status }) => ({ branchId, status }));
    }

    it.each(['campaign-receipt-delivered', 'match-completed'] as const)(
      'blocks the verified candidate if %s becomes true just before activation',
      async (reason) => {
        const before = effectiveHead();
        let boundaryReads = 0;
        const result = await commitGmCombatRewind(
          deps({
            readOutcomeId: async () => {
              if (++boundaryReads === 2) {
                if (reason === 'match-completed')
                  await store.closeMatch(MATCH_ID);
                else recordCampaignReceipt(db, 'outcome-1', AT);
              }
              return 'outcome-1';
            },
            isMatchCompleted: async () =>
              (await store.getMatchMeta(MATCH_ID)).status === 'completed',
          }),
          gmAuthority(),
          request(),
        );

        expect(boundaryReads).toBe(2);
        expect(result).toMatchObject({ kind: 'refused', reason });
        expect(effectiveHead()).toEqual(before);
        expect(candidateStatuses()).toMatchObject([{ status: 'blocked' }]);
        expect(leases().readLiveLease(STREAM)).toBeNull();
        expect(census().supersessions).toEqual([]);
      },
    );

    it.each(['gm-role-required', 'fog-preview-unsupported'] as const)(
      'blocks the verified candidate if the host may no longer go back: %s',
      async (reason) => {
        const before = effectiveHead();
        let asked = 0;
        const result = await commitGmCombatRewind(
          deps({
            hostRefusal: async () =>
              ++asked === 1 ? null : { kind: 'refused', reason, detail: '' },
          }),
          gmAuthority(),
          request(),
        );

        expect(asked).toBe(2);
        expect(result).toMatchObject({ kind: 'refused', reason });
        expect(effectiveHead()).toEqual(before);
        expect(candidateStatuses()).toMatchObject([{ status: 'blocked' }]);
        expect(leases().readLiveLease(STREAM)).toBeNull();
      },
    );

    it('a failure after the candidate exists leaves it blocked and the error unchanged', async () => {
      let boundaryReads = 0;
      await expect(
        commitGmCombatRewind(
          deps({
            readOutcomeId: async () => {
              // The second boundary read sits just before activation.
              if (++boundaryReads === 2)
                throw new Error('injected: activation failed');
              return null;
            },
          }),
          gmAuthority(),
          request(),
        ),
      ).rejects.toThrow('injected: activation failed');

      expect(candidateStatuses()).toEqual([
        { branchId: expect.any(String), status: 'blocked' },
      ]);
      expect(effectiveHead().branchId).toBe('root');
      expect(leases().readLiveLease(STREAM)).toBeNull();
    });

    it('a candidate stranded by an earlier lease is blocked by the next commit, which still activates', async () => {
      const stranded = strandCandidate();

      const result = await commitGmCombatRewind(
        deps(),
        gmAuthority(),
        request(),
      );

      expect(result.kind).toBe('committed');
      if (result.kind !== 'committed') return;
      expect(branches().requireBranch(STREAM, stranded).status).toBe('blocked');
      expect(
        branches().requireBranch(STREAM, result.activatedBranchId).status,
      ).toBe('effective');
    });

    it('the sweep never touches the candidate the current commit builds', async () => {
      const stranded = strandCandidate();
      const seenBeforeActivation: Array<{
        readonly branchId: string;
        readonly status: string;
      }> = [];
      let boundaryReads = 0;

      const result = await commitGmCombatRewind(
        deps({
          readOutcomeId: async () => {
            if (++boundaryReads === 2)
              seenBeforeActivation.push(...candidateStatuses());
            return null;
          },
        }),
        gmAuthority(),
        request(),
      );

      expect(result.kind).toBe('committed');
      if (result.kind !== 'committed') return;
      expect(seenBeforeActivation).toEqual(
        expect.arrayContaining([
          { branchId: stranded, status: 'blocked' },
          { branchId: result.activatedBranchId, status: 'building' },
        ]),
      );
      expect(seenBeforeActivation).toHaveLength(2);
    });

    /**
     * A candidate whose lease was released before activation, as a
     * crashed or abandoned correction leaves it.
     */
    function strandCandidate(): string {
      const lease = leases().acquireCorrectionLease({
        ...STREAM,
        owner: 'crashed-host',
        actor: 'gm-1',
        reason: 'abandoned correction',
        ttlMs: TTL_MS,
        expectedBranchId: 'root',
        expectedRevision: HEAD_REVISION,
        expectedDigest: headDigest(HEAD_REVISION),
        expectedGeneration: 1,
      });
      const candidate = createCorrectionCandidateBranch(db, leases(), {
        ...STREAM,
        leaseId: lease.leaseId,
        owner: lease.owner,
        fencingEpoch: lease.fencingEpoch,
        baseRevision: TARGET_REVISION,
        createdAt: AT,
      });
      leases().releaseCorrectionLease(STREAM, {
        leaseId: lease.leaseId,
        owner: lease.owner,
      });
      expect(candidate.status).toBe('building');
      return candidate.branchId;
    }
  });

  it.each([
    {
      name: 'gm-role-required' as const,
      run: () => commitGmCombatRewind(deps(), gmAuthority('player'), request()),
    },
    {
      name: 'actor-mismatch' as const,
      run: () =>
        commitGmCombatRewind(
          deps(),
          gmAuthority('gm', 'gm-1'),
          request({ actor: 'other-gm' }),
        ),
    },
    {
      name: 'no-authoritative-history' as const,
      run: () =>
        commitGmCombatRewind(
          deps(),
          gmAuthority(),
          request({ matchId: 'stream-unregistered' }),
        ),
    },
    {
      name: 'rewind-target-above-head' as const,
      run: () =>
        commitGmCombatRewind(
          deps(),
          gmAuthority(),
          request({ targetRevision: HEAD_REVISION }),
        ),
    },
    {
      name: 'rewind-target-below-branch-base' as const,
      run: () =>
        commitGmCombatRewind(
          deps(),
          gmAuthority(),
          request({ targetRevision: 0 }),
        ),
    },
    {
      name: 'STALE_REVISION' as const,
      run: () =>
        commitGmCombatRewind(
          deps(),
          gmAuthority(),
          request({ expectedRevision: HEAD_REVISION - 1 }),
        ),
    },
    {
      name: 'correction-lease-held' as const,
      run: () => {
        leases().acquireCorrectionLease({
          ...STREAM,
          owner: 'host-other',
          actor: 'gm-2',
          reason: 'other correction',
          ttlMs: TTL_MS,
          expectedBranchId: 'root',
          expectedRevision: HEAD_REVISION,
          expectedDigest: headDigest(HEAD_REVISION),
          expectedGeneration: 1,
        });
        return commitGmCombatRewind(deps(), gmAuthority(), request());
      },
    },
    {
      name: 'generation-exhausted' as const,
      run: () => {
        db.prepare(
          `UPDATE event_history_effective_heads
              SET effective_generation = ?
            WHERE stream_id = ?`,
        ).run(Number.MAX_SAFE_INTEGER, MATCH_ID);
        return commitGmCombatRewind(
          deps(),
          gmAuthority(),
          request({ expectedGeneration: Number.MAX_SAFE_INTEGER }),
        );
      },
    },
  ])('R5 releases the lease on refusal $name', async ({ name, run }) => {
    const result = await run();
    expect(result.kind).toBe('refused');
    if (result.kind !== 'refused') return;
    expect(result.reason).toBe(name);
    const live = leases().readLiveLease(STREAM);
    if (name === 'correction-lease-held') {
      expect(live?.owner).toBe('host-other');
      return;
    }
    expect(live).toBeNull();
  });
});
