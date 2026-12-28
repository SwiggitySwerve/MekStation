/**
 * The match checkpoint door through the real `recoverActiveMatches`, where a
 * wrong exclusive tail bound could hide behind a full replay.
 */

import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import type { IMatchEventSource } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';

import { buildGmCombatRewindCommitDeps } from '@/api-routes/rewindCommitDeps';
import { AUTHORITY_HISTORY_START } from '@/lib/events/checkpoints/AuthorityRecovery';
import { BranchCheckpointCache } from '@/lib/events/checkpoints/BranchCheckpointCache';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { digestReplayCheckpointState } from '@/lib/events/replay/ReplayCheckpointCompatibility';
import { revisionForMatchSequence } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { addSpectatorSeat } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { MATCH_BASELINE_BRANCH_ID } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { matchStoreHistoryReader } from '@/lib/multiplayer/server/MatchCheckpointHistory';
import { _setCombatJournalAuthorityModeForTests } from '@/lib/multiplayer/server/matchJournalAuthority';
import {
  createMatchSessionProjector,
  foldMatchSession,
  matchAuthoritativePipeline,
} from '@/lib/multiplayer/server/MatchSessionProjector';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';

import { DurableMatchStore } from '../DurableMatchStore';
import { commitGmCombatRewind } from '../history/GmCombatRewindCommit';
import { matchStreamRef } from '../history/GmCombatRewindPreview';
import { openViewerProbe } from '../history/rewindViewerProbe';
import { InMemoryMatchStore } from '../InMemoryMatchStore';
import { recoverActiveMatches } from '../MatchRecovery';
import { consultMatchRecoveryJournalHead } from '../MatchRecoveryJournalHead';
import { doorLog } from './matchRecoveryDoorLog.test-helpers';

const MATCH_ID = 'match-ckpt-eq';
const RECORDED_AT = '2026-09-02T00:00:00.000Z';

const {
  events: EVENTS,
  headRevision: HEAD_REVISION,
  digest: FULL_DIGEST,
} = doorLog(MATCH_ID, RECORDED_AT);
const BASE_REVISION = 4;

const META: IMatchMeta = {
  matchId: MATCH_ID,
  // Holds no side, or a match with hidden information could not be taken back.
  hostPlayerId: 'referee',
  seats: addSpectatorSeat([], { playerId: 'referee', displayName: 'Referee' }),
  playerIds: ['p1', 'p2'],
  sideAssignments: [
    { playerId: 'p1', side: 'player' },
    { playerId: 'p2', side: 'opponent' },
  ],
  status: 'active',
  createdAt: RECORDED_AT,
  updatedAt: RECORDED_AT,
  config: { mapRadius: 6, turnLimit: 5, fogOfWar: true },
};

async function writeLog(store: IMatchStore): Promise<void> {
  await store.createMatch(META);
  for (const event of EVENTS) {
    await store.appendEvent(MATCH_ID, event);
  }
}

async function recordBase(source: IMatchEventSource): Promise<void> {
  const projector = createMatchSessionProjector(MATCH_ID);
  const pipeline = matchAuthoritativePipeline(MATCH_ID, projector);
  const history = matchStoreHistoryReader(source, MATCH_ID);
  const digest = await history.chainDigestAt(BASE_REVISION);
  if (digest === null) throw new Error('missing chain digest at base');
  const prefix = EVENTS.filter(
    (event) => revisionForMatchSequence(event.sequence) <= BASE_REVISION,
  );
  new BranchCheckpointCache(getSQLiteService().getDatabase()).record(
    pipeline,
    BASE_REVISION,
    digest,
    foldMatchSession(MATCH_ID, prefix),
    RECORDED_AT,
  );
}

describe('match recovery checkpoint door', () => {
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'match-ckpt-door-'));
    resetSQLiteService();
  });

  afterEach(async () => {
    resetSQLiteService();
    await rm(dir, { recursive: true, force: true, maxRetries: 3 });
  });

  describe('when SQLite can offer a checkpoint', () => {
    let store: DurableMatchStore;

    beforeEach(async () => {
      getSQLiteService({ path: path.join(dir, 'checkpoints.db') }).initialize();
      store = new DurableMatchStore({ path: path.join(dir, 'matches.db') });
      await writeLog(store);
      await recordBase(store);
    });

    afterEach(() => {
      store.close();
    });

    // The same door on both arms. A stream seeded at creation is on the
    // journal arm.
    describe.each(['legacy', 'journal'])('on the %s arm', (arm) => {
      beforeEach(async () => {
        if (arm !== 'journal') return;
        _setCombatJournalAuthorityModeForTests('enabled');
        await store.seedJournalFromInitialEvents!(MATCH_ID, EVENTS);
        // The head is persisted state; recovery must not need the flag.
        _setCombatJournalAuthorityModeForTests('off');
        expect(
          await consultMatchRecoveryJournalHead(store, MATCH_ID),
        ).toMatchObject({ kind: 'journal', headRevision: HEAD_REVISION });
      });

      afterEach(() => {
        _setCombatJournalAuthorityModeForTests(null);
      });

      it('recovers through the checkpoint door and reads only the tail', async () => {
        const spy = jest.spyOn(store, 'getEvents');

        const result = await recoverActiveMatches(store);
        const host = result.hosts.get(MATCH_ID);

        expect(result.failed).toStrictEqual([]);
        expect(host).toBeDefined();
        expect(
          digestReplayCheckpointState(host!.getSessionForTests()),
        ).toStrictEqual(FULL_DIGEST);

        // A checkpoint at revision R covers through sequence R-1, so the tail is
        // read from sequence R.
        expect(
          spy.mock.calls.filter(([, fromSeq]) => fromSeq !== 0),
        ).toStrictEqual([[MATCH_ID, 4]]);
      });

      it('records a fresh checkpoint at the live head after recovery', async () => {
        const result = await recoverActiveMatches(store);
        expect(result.hosts.has(MATCH_ID)).toBe(true);

        const offer = await new BranchCheckpointCache(
          getSQLiteService().getDatabase(),
        ).offer(
          matchAuthoritativePipeline(
            MATCH_ID,
            createMatchSessionProjector(MATCH_ID),
          ),
          HEAD_REVISION,
          matchStoreHistoryReader(store, MATCH_ID),
        );

        expect(offer).not.toBeNull();
        expect(offer!.metadata.revision).toBe(HEAD_REVISION);
      });
    });
  });

  it('boot after a committed rewind yields the rewound session', async () => {
    const store = new DurableMatchStore({ path: path.join(dir, 'rewind.db') });
    getSQLiteService({
      path: path.join(dir, 'rewind-journal.db'),
    }).initialize();
    // Two orders, so the rewind target is where one order ends.
    const opening = EVENTS.slice(0, BASE_REVISION);
    await store.createMatch(META);
    for (const event of opening) {
      await store.appendEvent(MATCH_ID, event);
    }
    const db = getSQLiteService().getDatabase();
    // The log reaches the journal through the S1 mirror's create-path
    // seed, the history the commit anchors its candidate to and verifies
    // against (U21). The head is persisted state; the rest of the row
    // runs with no mode set.
    _setCombatJournalAuthorityModeForTests('enabled');
    try {
      await store.seedJournalFromInitialEvents(MATCH_ID, opening);
      expect(
        await store.appendCommandBatch(MATCH_ID, {
          commandId: 'after-target',
          actorId: META.hostPlayerId,
          expectedRevision: BASE_REVISION,
          events: EVENTS.slice(BASE_REVISION),
        }),
      ).toMatchObject({ kind: 'committed' });
    } finally {
      _setCombatJournalAuthorityModeForTests(null);
    }
    const stream = matchStreamRef(MATCH_ID);
    const branches = new SQLiteEventHistoryBranchStore(db);
    const streamHead = readEffectiveStreamHead(db, branches, stream);
    expect(streamHead).toMatchObject({
      branchId: MATCH_BASELINE_BRANCH_ID,
      revision: HEAD_REVISION,
    });
    const effective = branches.readEffectiveHead(stream);
    if (effective === null) {
      throw new Error('the mirror left no effective head');
    }
    const committed = await commitGmCombatRewind(
      buildGmCombatRewindCommitDeps({
        store,
        meta: META,
        // Who sees a difference is not looked at here.
        probe: openViewerProbe(META),
        priorHeadRevision: streamHead.revision,
        nowIso: () => RECORDED_AT,
      }),
      {
        actorId: META.hostPlayerId,
        role: 'gm',
        gameId: MATCH_ID,
        ownedStateRefs: [`game:${MATCH_ID}`],
      },
      {
        matchId: MATCH_ID,
        targetRevision: BASE_REVISION,
        expectedBranchId: streamHead.branchId,
        expectedRevision: streamHead.revision,
        expectedDigest: streamHead.digest,
        expectedGeneration: effective.effectiveGeneration,
        actor: META.hostPlayerId,
        reason: 'authorized combat rewind',
      },
    );
    expect(committed).toMatchObject({ kind: 'committed' });
    const recovered = await recoverActiveMatches(store);
    const host = recovered.hosts.get(MATCH_ID);
    expect(host).toBeDefined();
    const prefix = EVENTS.filter(
      (event) => revisionForMatchSequence(event.sequence) <= BASE_REVISION,
    );
    expect(host!.getSessionForTests().currentState.phase).toBe(
      foldMatchSession(MATCH_ID, prefix).currentState.phase,
    );
    store.close();
  });

  it('falls back to the reference port when SQLite is not initialized', async () => {
    expect(getSQLiteService().isInitialized()).toBe(false);
    const store = new InMemoryMatchStore();
    await writeLog(store);
    const spy = jest.spyOn(store, 'getEvents');

    const result = await recoverActiveMatches(store);
    const host = result.hosts.get(MATCH_ID);

    expect(result.failed).toStrictEqual([]);
    expect(host).toBeDefined();
    expect(
      digestReplayCheckpointState(host!.getSessionForTests()),
    ).toStrictEqual(FULL_DIGEST);
    // One full-log read. AUTHORITY_HISTORY_START is -1; both stores
    // clamp fromSeq <= 0 to sequence 0, so this is the InMemory promise.
    expect(spy.mock.calls).toStrictEqual([[MATCH_ID, AUTHORITY_HISTORY_START]]);
  });
});
