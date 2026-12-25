/** Where a hosted battle can go back to, read from a real journal. */

import type Database from 'better-sqlite3';

import { activateCandidateBranch } from '@/lib/events/journal/EventHistoryActivation';
import { SQLiteEventHistoryArtifactManifestStore } from '@/lib/events/journal/EventHistoryArtifactManifest';
import { createCorrectionCandidateBranch } from '@/lib/events/journal/EventHistoryCandidateBuild';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameEventType, GamePhase } from '@/types/gameplay';

import { readGmRewindPoints, splitsAnOrder } from '../gmRewindPoints';

const STREAM = { streamType: 'match', streamId: 'match-points' } as const;
const AT = '2026-12-24T12:00:00.000Z';

describe('rewind points', () => {
  let db: Database.Database;
  let branches: SQLiteEventHistoryBranchStore;

  beforeEach(() => {
    resetSQLiteService();
    const service = getSQLiteService({ path: ':memory:' });
    service.initialize();
    db = service.getDatabase();
    branches = new SQLiteEventHistoryBranchStore(db);
  });
  afterEach(() => resetSQLiteService());

  /** One order: its events all enter the journal under one command. */
  async function order(
    commandId: string,
    types: readonly GameEventType[],
    phase: GamePhase,
    turn = 1,
  ): Promise<void> {
    const head = readEffectiveStreamHead(db, branches, STREAM);
    const result = await new SQLiteEventJournal(db, () => AT).append({
      ...STREAM,
      expectedBranchId: head.branchId,
      expectedRevision: head.revision,
      commandId,
      principal: {
        actorKind: 'human',
        actorId: 'host',
        authorityType: 'host',
        authorityId: STREAM.streamId,
      },
      events: types.map((type, index) => ({
        eventId: `${commandId}-${index}`,
        eventType: type,
        eventVersion: 1,
        correlationId: commandId,
        causationEventIds: [],
        occurredAt: AT,
        payload: {
          matchEvent: {
            id: `${commandId}-${index}`,
            gameId: STREAM.streamId,
            sequence: head.revision + index,
            timestamp: AT,
            type,
            turn,
            phase,
            payload: {},
          },
          expectedPostStateDigest: null,
        },
        entityRefs: [],
      })),
    });
    expect(result.kind).toBe('committed');
  }

  async function threeOrders(): Promise<void> {
    await order('create', [GameEventType.GameCreated], GamePhase.Initiative, 0);
    await order('start', [GameEventType.GameStarted], GamePhase.Initiative);
    await order(
      'move',
      [GameEventType.MovementDeclared, GameEventType.MovementLocked],
      GamePhase.Movement,
    );
    await order(
      'fire',
      [GameEventType.AttackDeclared, GameEventType.AttackLocked],
      GamePhase.WeaponAttack,
      2,
    );
  }

  function rewindTo(revision: number): void {
    const head = readEffectiveStreamHead(db, branches, STREAM);
    const leases = new SQLiteEventHistoryCorrectionLeaseStore(db, branches);
    const manifests = new SQLiteEventHistoryArtifactManifestStore(db);
    const lease = leases.acquireCorrectionLease({
      ...STREAM,
      owner: 'test',
      actor: 'host',
      reason: 'rewind',
      ttlMs: 30_000,
      expectedBranchId: head.branchId,
      expectedRevision: head.revision,
      expectedDigest: head.digest,
      expectedGeneration:
        branches.requireEffectiveHead(STREAM).effectiveGeneration,
    });
    const held = {
      leaseId: lease.leaseId,
      owner: lease.owner,
      fencingEpoch: lease.fencingEpoch,
    };
    const { branchId } = createCorrectionCandidateBranch(db, leases, {
      ...STREAM,
      ...held,
      baseRevision: revision,
      createdAt: AT,
    });
    manifests.sealArtifactManifest(STREAM, branchId, [], AT);
    activateCandidateBranch(db, branches, leases, manifests, {
      stream: STREAM,
      candidateBranchId: branchId,
      held,
      reason: 'rewind',
      activatedAt: AT,
    });
    leases.releaseCorrectionLease(STREAM, held);
  }

  const splits = (revision: number): boolean =>
    splitsAnOrder(
      db,
      branches,
      STREAM,
      branches.requireEffectiveHead(STREAM).branchId,
      revision,
    );

  it('answers nothing for a battle without a journal', () => {
    expect(readGmRewindPoints(db, branches, STREAM)).toEqual([]);
  });

  it('lists the ends of whole orders before the head, but not the setup', async () => {
    await threeOrders();
    expect(readGmRewindPoints(db, branches, STREAM)).toEqual([
      {
        revision: 2,
        orderFirstRevision: 2,
        turn: 1,
        phase: GamePhase.Initiative,
      },
      {
        revision: 4,
        orderFirstRevision: 3,
        turn: 1,
        phase: GamePhase.Movement,
      },
    ]);
    expect([1, 2, 3, 4, 5, 6].filter(splits)).toEqual([3, 5]);
  });

  it('starts at the last rewind, and goes on with the orders given after it', async () => {
    await threeOrders();
    rewindTo(4);
    expect(readGmRewindPoints(db, branches, STREAM)).toEqual([]);

    await order(
      'other-fire',
      [GameEventType.AttackDeclared, GameEventType.AttackLocked],
      GamePhase.WeaponAttack,
    );
    await order('next', [GameEventType.PhaseChanged], GamePhase.Heat);
    expect(
      readGmRewindPoints(db, branches, STREAM).map(({ revision }) => revision),
    ).toEqual([4, 6]);
    expect([4, 5, 6].filter(splits)).toEqual([5]);
  });
});
