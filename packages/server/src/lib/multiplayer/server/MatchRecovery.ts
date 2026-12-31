/**
 * MatchRecovery — server-startup active-match recovery.
 *
 * On server startup the
 * recovery routine queries the durable store for every match with
 * `status: 'active'` and, for each one, constructs a fresh
 * `ServerMatchHost` whose `InteractiveSession` is rebuilt by replaying
 * the stored event log. This satisfies the existing `multiplayer-server`
 * "Server Restart Survives Matches" requirement against a real durable
 * backend rather than only the in-memory store.
 *
 * A reconnecting client's `SessionJoin` with its `lastSeq` then streams
 * the missing events through the already-built replay path — recovery
 * does not need to do anything special for that; the replay module
 * reads straight from the store.
 *
 * Robustness (design D2/D3 risk mitigation): the durable store's
 * `appendEvent` is transactional, so the log never contains a torn
 * write — recovery replays only fully-committed events. A match whose
 * log cannot be rebuilt (missing `GameCreated`, corrupt blob) is
 * skipped with a warning rather than crashing the whole boot.
 */

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { AuthorityRecoveryBlockedReason } from '@/lib/events/checkpoints/AuthorityRecovery';
import type { IBranchCheckpointPipeline } from '@/lib/events/checkpoints/AuthorityRecoveryPort';
import type { ReplayQuarantineRegistry } from '@/lib/events/replay/ReplayQuarantineRegistry';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import { quarantineAuthorityCorruption } from '@/lib/events/checkpoints/AuthorityQuarantine';
import {
  AuthorityRecoveryBlockedError,
  referenceRecoveryPort,
} from '@/lib/events/checkpoints/AuthorityRecovery';
import {
  BranchCheckpointCache,
  checkpointRecoveryPort,
} from '@/lib/events/checkpoints/AuthorityRecoveryPort';
import { gateReplaySurfaceHistory } from '@/lib/events/replay/ReplaySurfaceGate';
import { revisionForMatchSequence } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { matchStoreHistoryReader } from '@/lib/multiplayer/server/MatchCheckpointHistory';
import { preflightMatchPublications } from '@/lib/multiplayer/server/MatchPublicationReadability';
import {
  createMatchSessionProjector,
  foldMatchSession,
  matchAuthoritativePipeline,
} from '@/lib/multiplayer/server/MatchSessionProjector';
import { publishDurableCombatOutcome } from '@/lib/multiplayer/server/publishDurableCombatOutcome';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { UnreadableStoredEventError } from '@/utils/gameplay/gameEvents/serialization';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import { logger } from '@/utils/logger';

import { releaseLeftoverSpectators } from './lobby/spectatorBootSweep';
import { markMatchCompleted } from './matchCompletion';
import { consultMatchRecoveryJournalHead } from './MatchRecoveryJournalHead';
import { recoverStoredMatchSession } from './matchUnitBootstrap';
import { ServerMatchHost } from './ServerMatchHost';
import {
  seatedPlayerIds,
  tryFoldActivatedRewindBranch,
} from './ServerMatchHostRewindRebuild';

/**
 * Capability a store must expose to be recoverable: the standard
 * `IMatchStore` surface plus `listActiveMatches()`. `DurableMatchStore`
 * implements this; the in-memory store can opt in too (it just won't
 * have anything to recover after a process restart).
 */
export interface IRecoverableMatchStore extends IMatchStore {
  listActiveMatches(): Promise<readonly IMatchMeta[]>;
}

/** One refused authority, and why. */
export interface IMatchRecoveryBlock {
  readonly matchId: string;
  readonly reason: AuthorityRecoveryBlockedReason;
  readonly evidence: readonly string[];
}

/** Result of a recovery sweep — surfaced for logging + tests. */
export interface IMatchRecoveryResult {
  /** Hosts successfully re-instantiated, keyed by matchId. */
  readonly hosts: ReadonlyMap<string, ServerMatchHost>;
  /** Match ids that were active but could not be rebuilt. */
  readonly failed: readonly string[];
  /**
   * The subset of `failed` whose AUTHORITY DATA was refused, with the
   * typed reason. `failed` stays exactly what it was so existing callers
   * are untouched; this says why, which a bare id never could.
   */
  readonly blocked: readonly IMatchRecoveryBlock[];
  /**
   * Present only when the caller asked for `deferCheckpointWrites`: the
   * checkpoint writes this sweep would have made, in sweep order, for the
   * caller to run after the server listens. Absent otherwise, so an
   * inline sweep's result is exactly what it was.
   */
  readonly deferredCheckpointWrites?: readonly IDeferredCheckpointWrite[];
}

export interface IMatchRecoveryOptions {
  /**
   * Boot only. Queue each recovered match's checkpoint write instead of
   * making it inline, so the server can listen first. The write itself
   * is unchanged: same row, same bytes. A checkpoint is a cache, so a
   * process that dies before running the queue loses only acceleration;
   * the next boot recovers through the earlier row or a full replay.
   */
  readonly deferCheckpointWrites?: boolean;
  /** Boot only. Running matches that are recovered after it, one by one. */
  readonly putOff?: Pick<ReadonlySet<string>, 'has'>;
}

/** One queued checkpoint write (see `deferCheckpointWrites`). */
export interface IDeferredCheckpointWrite {
  readonly matchId: string;
  readonly write: () => Promise<void>;
}

/**
 * The checkpoint for one recovered match, at the head it was recovered to.
 *
 * The row's chain digest is computed from the row's OWN events, captured
 * here, never from the store at write time: the store's tail can be
 * superseded between recovery and a deferred write, and a digest read
 * then would vouch for events the row does not hold. Computed this way a
 * row's events always chain to its `source_tail_digest`, so an offer that
 * matches that digest against the live chain has matched the events too.
 *
 * The row holds the very session the host adopts, not a copy. That is
 * safe because nothing updates a session in place (every engine path
 * replaces it; see A6's gameSessionLiteralOwnership test), so the row
 * records what recovery produced.
 *
 * A row is recorded only when the captured events end exactly at
 * `headRevision`. On the legacy arm the head comes from one read and the
 * fold from a later one, so an append landing in between puts events past
 * the head into the session; a row at the head holding them would fold
 * those events twice when a later recovery offers it. Such a recovery
 * makes no claim and writes no row; the next recovery records one.
 */
function recoveredCheckpoint(
  cache: BranchCheckpointCache,
  pipeline: IBranchCheckpointPipeline,
  headRevision: number,
  recovered: IGameSession,
): {
  readonly assertSlotAccepts: () => Promise<void>;
  readonly write: () => Promise<void>;
} {
  const last = recovered.events[recovered.events.length - 1];
  const endsAtHead =
    last !== undefined &&
    revisionForMatchSequence(last.sequence) === headRevision;
  const ownHistory = matchStoreHistoryReader(
    { getEvents: async () => recovered.events },
    recovered.matchId ?? recovered.id,
    { buildOnce: true },
  );
  const ownDigest = async (): Promise<string | null> =>
    endsAtHead ? ownHistory.chainDigestAt(headRevision) : null;
  return {
    assertSlotAccepts: () =>
      cache.assertSlotAccepts(pipeline, headRevision, ownDigest),
    write: async () => {
      const digest = await ownDigest();
      if (digest !== null) {
        cache.record(
          pipeline,
          headRevision,
          digest,
          recovered,
          recovered.updatedAt,
        );
      }
    },
  };
}

/**
 * True iff the store exposes the `listActiveMatches` recovery hook.
 */
function isRecoverableMatchStore(
  store: IMatchStore,
): store is IRecoverableMatchStore {
  return (
    typeof (store as Partial<IRecoverableMatchStore>).listActiveMatches ===
    'function'
  );
}

/** Throws unless the host-restart replay surface can read this history. */
function assertReadableRecoveryHistory(
  matchId: string,
  events: readonly IGameEvent[],
): void {
  const gate = gateReplaySurfaceHistory(events, {
    surfaceId: 'host-restart',
    streamId: matchId,
    formatId: 'match-broadcast',
    formatVersion: 1,
  });
  if (gate.kind === 'blocked')
    throw new AuthorityRecoveryBlockedError({
      kind: 'blocked',
      reason: 'replay-failed',
      evidence: gate.blockedEvents.map(
        (event) => `${event.sequence}:${event.eventType}:${event.message}`,
      ),
    });
}

/**
 * Rebuild an `InteractiveSession` from a persisted event log. Every recovery
 * fold below goes through `recoverStoredMatchSession`, which owns the
 * stored-match recovery and its producer-3 trusted-host dice guard. Catalog
 * units are read from disk: boot recovery runs before the listener the fetch
 * catalog would call (MP-RECOVERY-UNITS-1), and a recovered host without its
 * per-unit adapted state throws on move or attack.
 */
export async function rebuildSessionFromEvents(
  matchId: string,
  events: readonly IGameEvent[],
  meta?: Pick<IMatchMeta, 'coopMission' | 'unitBootstrap'>,
): Promise<InteractiveSession> {
  assertReadableRecoveryHistory(matchId, events);
  const session = hydrateGameSessionFromEvents(matchId, events);
  return recoverStoredMatchSession(session, meta);
}

/**
 * Build the host for a rebuilt session and register it.
 *
 * Shared by the journal-head path and the legacy checkpoint path so the
 * two cannot drift on the order the cursors are restored in: the
 * undelivered-only broadcast consults the persisted cursors, so the
 * drain of publications the dead process never sent has to run after
 * the restore, not before it.
 */
async function registerRecoveredHost(
  hosts: Map<string, ServerMatchHost>,
  store: IMatchStore,
  meta: IMatchMeta,
  state: IGameSession,
): Promise<void> {
  const { matchId } = meta;
  if (await repairCompletedMatch(store, matchId, state)) return;
  const session = await recoverStoredMatchSession(state, meta);
  const host = await ServerMatchHost.recover(matchId, store, session);
  await host.restorePersistedViewerDeliveries();
  await host.resumePendingEventPublications();
  hosts.set(matchId, host);
}

/** Only validated effective history may repair stale lifecycle metadata. */
async function repairCompletedMatch(
  store: IMatchStore,
  matchId: string,
  state: IGameSession,
): Promise<boolean> {
  if (!(await markMatchCompleted(store, matchId, state.events))) return false;
  logger.info(`[MatchRecovery] repaired completed match ${matchId}`);
  return true;
}

/**
 * Every `active` match, or only the named one. A lobby is rebuilt when a player
 * comes back to it, so only by name.
 */
async function matchesToRecover(
  store: IRecoverableMatchStore,
  matchId: string | undefined,
): Promise<readonly IMatchMeta[]> {
  const active = await store.listActiveMatches();
  if (matchId === undefined) return active;
  const named = active.filter((meta) => meta.matchId === matchId);
  if (named.length > 0) return named;
  const meta = await store.getMatchMeta(matchId);
  return meta.status === 'lobby' && !meta.coopMission ? [meta] : [];
}

/**
 * What is wrong with a match's signed record, or null. Another state than the
 * recorded one is no damage: a newer build may keep more about a unit. It is
 * reported and the match goes on.
 */
function recordDamage(
  store: IMatchStore,
  matchId: string,
): Pick<IMatchRecoveryBlock, 'reason' | 'evidence'> | null {
  const record = store.checkMatchRecord?.(matchId);
  if (record?.kind === 'broken') {
    logger.error(
      `[MatchRecovery] the record of match ${matchId} is damaged: ${record.message}`,
    );
    return {
      reason: record.problem === 'missing' ? 'sequence-gap' : 'broken-lineage',
      evidence: [record.message],
    };
  }
  if (record?.kind === 'intact' && record.stateDiffersAt !== null) {
    logger.warn(
      `[MatchRecovery] match ${matchId}, recorded by ${record.header.appVersion}, reaches another state in this build after entry ${record.stateDiffersAt}`,
    );
  }
  return null;
}

/**
 * Recover every `active` match in the durable store. For each match,
 * the event log is replayed into an `InteractiveSession` and a
 * `ServerMatchHost` is re-instantiated via `ServerMatchHost.recover`.
 * Returns the rebuilt hosts so the caller (the `MatchHostRegistry`
 * bootstrap) can register them for the WebSocket upgrade handler.
 */
export async function recoverActiveMatches(
  store: IMatchStore,
  quarantine?: ReplayQuarantineRegistry,
  matchId?: string,
  options: IMatchRecoveryOptions = {},
): Promise<IMatchRecoveryResult> {
  const hosts = new Map<string, ServerMatchHost>();
  const failed: string[] = [];
  const blocked: IMatchRecoveryBlock[] = [];
  const deferred: IDeferredCheckpointWrite[] | null =
    options.deferCheckpointWrites === true ? [] : null;
  const result = (): IMatchRecoveryResult =>
    deferred === null
      ? { hosts, failed, blocked }
      : { hosts, failed, blocked, deferredCheckpointWrites: deferred };
  // Only an open global database can offer a checkpoint, whatever the store;
  // without one the reference port is used.
  const sqlite = getSQLiteService();
  const cache = sqlite.isInitialized()
    ? new BranchCheckpointCache(sqlite.getDatabase())
    : null;

  if (!isRecoverableMatchStore(store)) {
    // A store without the recovery hook has nothing to recover.
    return result();
  }

  let active: readonly IMatchMeta[];
  try {
    active = (await matchesToRecover(store, matchId)).filter(
      (meta) => !options.putOff?.has(meta.matchId),
    );
  } catch (e) {
    logger.warn('[MatchRecovery] failed to enumerate active matches', e);
    if (matchId !== undefined) failed.push(matchId);
    return result();
  }

  for (const meta of active) {
    // The full pass is the boot pass: no socket survived the restart, so
    // persisted spectator seats are crash leftovers. A scoped pass is the
    // runtime co-op rebuild, where a fresh registration must stay.
    if (matchId === undefined) await releaseLeftoverSpectators(store, meta);
    try {
      // Launched, and stopped before its opening was stored: the units are in
      // the metadata, so whoever comes first opens the battle from them.
      if (
        meta.config.fogOfWar &&
        meta.unitBootstrap &&
        !meta.coopMission &&
        (await store.getEvents(meta.matchId, 0)).length === 0
      )
        continue;
      const damage = recordDamage(store, meta.matchId);
      if (damage !== null) {
        failed.push(meta.matchId);
        blocked.push({ matchId: meta.matchId, ...damage });
        if (quarantine !== undefined) {
          quarantineAuthorityCorruption(
            quarantine,
            { authorityType: 'match', authorityId: meta.matchId },
            { kind: 'blocked', ...damage },
          );
        }
        continue;
      }
      // A committed rewind leaves a non-root effective branch. Fold
      // that path here — the store log is still the untruncated line.
      const rewound = await tryFoldActivatedRewindBranch(store, meta.matchId);
      if (rewound !== null) {
        assertReadableRecoveryHistory(meta.matchId, rewound.session.events);
        await preflightMatchPublications(
          meta.matchId,
          store,
          rewound.session.events,
          [],
        );
        if (await repairCompletedMatch(store, meta.matchId, rewound.session))
          continue;
        const session = await recoverStoredMatchSession(rewound.session, meta);
        const host = await ServerMatchHost.recover(
          meta.matchId,
          store,
          session,
        );
        // Fold already left root; the recovered host serves that path.
        host.adoptServedBranch(rewound.branchId);
        const last = rewound.session.events[rewound.session.events.length - 1];
        // Same ceiling the live rebuild sets: store getEvents still
        // walks the untruncated log, so join replay must stop here.
        host.boundReplayToEffectiveHead(
          last === undefined ? -1 : last.sequence,
        );
        // The live rebuild's resync marks died with the old process, and
        // a client's lastSeq still names the superseded stream: mark the
        // seated players so their next join replays the new head (D-2c).
        host.markViewersForResync(await seatedPlayerIds(store, meta.matchId));
        // The mark ends with a player's first join. Another tab goes on from
        // the number it holds, and a replay may number a secret order
        // differently than it was sent. So the numbers of this branch are
        // restored; an old battle starts every tab again instead. After a cut
        // there are none yet, and every tab holds the earlier stream.
        if (rewound.cutTail) await host.startOldBattleAgain();
        else await host.restorePersistedViewerDeliveries();
        await host.resumePendingEventPublications();
        hosts.set(meta.matchId, host);
        continue;
      }
      // Validate the complete durable receipt chain before changing the
      // journal, then replay only whole batches beyond its current head.
      // This also heals a receipt committed before an opening mirror failed.
      if (store.recoverJournalBatches) {
        const catchUp = await store.recoverJournalBatches(meta.matchId);
        if (catchUp.kind === 'blocked') {
          failed.push(meta.matchId);
          blocked.push({
            matchId: meta.matchId,
            reason: catchUp.reason,
            evidence: catchUp.evidence,
          });
          continue;
        }
      }
      // No rewind. The journal head still answers for a mirrored
      // stream: which branch, and how far. S4 of the cutover.
      const journal = await consultMatchRecoveryJournalHead(
        store,
        meta.matchId,
      );
      if (journal.kind === 'diverged') {
        logger.warn(
          `[MatchRecovery] match ${meta.matchId} is not recoverable (partial-history)`,
          journal.evidence,
        );
        failed.push(meta.matchId);
        blocked.push({
          matchId: meta.matchId,
          reason: 'partial-history',
          evidence: journal.evidence,
        });
        // Not quarantined on purpose: a mirror that fell behind is a
        // desynchronized copy, not authority data that is wrong, and
        // quarantineAuthorityCorruption draws that same line.
        continue;
      }
      // A `journal` verdict does NOT get its own tail. It joins the
      // block below with the head as `headRevision`, so the four
      // properties that live inside the port — the empty-history
      // refusal, the event-identity integrity check, quarantine
      // eligibility, and the checkpoint refresh — apply to a
      // journal-path match exactly as they do to a legacy one (S4-R4).
      const projector =
        cache === null ? null : createMatchSessionProjector(meta.matchId);
      const pipeline =
        projector === null
          ? null
          : matchAuthoritativePipeline(meta.matchId, projector);
      // One build of the live chain per recovery, shared by every digest
      // the offer reads. (The checkpoint write chains its own captured
      // events instead; see recoveredCheckpoint.)
      const history =
        cache === null
          ? null
          : matchStoreHistoryReader(store, meta.matchId, { buildOnce: true });
      let headRevision = 0;
      if (journal.kind === 'journal') {
        // Stated by the consult rather than re-derived from the log's
        // last sequence. On this arm the two agree by construction —
        // disagreement is what `diverged` above already refused — and
        // taking the head is what keeps "rebuilt to the journal head"
        // true if that check ever loosens.
        headRevision = journal.headRevision;
      } else if (cache !== null) {
        const log = await store.getEvents(meta.matchId, 0);
        const last = log[log.length - 1];
        headRevision =
          last === undefined ? 0 : revisionForMatchSequence(last.sequence);
      }
      const recovery =
        cache !== null && pipeline !== null && history !== null
          ? checkpointRecoveryPort<IGameEvent, IGameSession>({
              cache,
              pipeline,
              headRevision,
              history,
              // The cached session is only a carrier for its events: the
              // `fold` below rebuilds every derived field from them. The
              // cached `currentState` is never read - its row is keyed by
              // projector version, not by reducer code, so after a deploy
              // it can be a state today's reducer would not produce.
              parse: (stateJson) => JSON.parse(stateJson) as IGameSession,
            })
          : referenceRecoveryPort<IGameEvent, IGameSession>();
      const verdict = await recovery({
        authorityId: meta.matchId,
        // An `active` match with no events is malformed, not a fresh one.
        emptyHistory: 'corrupt',
        // Exclusive: a checkpoint names the last revision it covers.
        // revision = sequence + 1, and getEvents returns sequence >=
        // fromSeq, so reading at R yields the event at revision R+1.
        // The old `fromExclusive + 1` assumed revision === sequence and
        // skipped that first tail event (the 15.3 A5-match kill).
        // AUTHORITY_HISTORY_START is -1; both stores clamp fromSeq <= 0
        // to 0, so a full-log read is unchanged.
        read: async (fromExclusive) => {
          const tail = await store.getEvents(meta.matchId, fromExclusive);
          // ONE read, so the exclusive-bound translation above lives in
          // exactly one place for both arms. The journal head is a
          // CEILING on top of it — the same bound the consult states on
          // the events it returns — never a second offset convention.
          return journal.kind === 'journal'
            ? tail.filter(
                (event) =>
                  revisionForMatchSequence(event.sequence) <=
                  journal.headRevision,
              )
            : tail;
        },
        revisionOf: (event) => revisionForMatchSequence(event.sequence),
        // A match log carries no digests, so lineage and digest checks
        // do not apply to it (the detector skips them for an authority
        // that carries none). Sequence continuity and event-identity
        // uniqueness are what this authority CAN be validated on.
        integrityOf: (event) => ({
          revision: event.sequence,
          receiptId: event.id,
          previousDigest: null,
          digest: null,
        }),
        // Exactly one full fold on either path. With a checkpoint, the
        // cached events plus the tail; an empty tail still folds, so no
        // derived state is ever taken from the cache. The cached events
        // ARE trusted: the offer checks the row's claimed chain digest
        // against the live chain, not the events inside it. That holds
        // for every row written by recoveredCheckpoint (its digest is
        // computed from its own events); rows written before that
        // relied on the write reading the same log the fold did.
        fold: (events, base) =>
          foldMatchSession(
            meta.matchId,
            base === undefined ? events : [...base.events, ...events],
          ),
      });
      // A refused authority is named and skipped. Nothing partial is
      // built from it: no session, no host, no registration.
      if (verdict.kind === 'blocked') {
        logger.warn(
          `[MatchRecovery] match ${meta.matchId} is not recoverable (${verdict.reason})`,
          verdict.evidence,
        );
        failed.push(meta.matchId);
        blocked.push({
          matchId: meta.matchId,
          reason: verdict.reason,
          evidence: verdict.evidence,
        });
        // Corruption quarantines THIS session and no other: the scope
        // key is the match id, and the sweep carries on to the next
        // match, which is what keeps a healthy session serving.
        if (quarantine !== undefined) {
          quarantineAuthorityCorruption(
            quarantine,
            { authorityType: 'match', authorityId: meta.matchId },
            verdict,
          );
        }
        continue;
      }
      assertReadableRecoveryHistory(meta.matchId, verdict.state.events);
      await preflightMatchPublications(
        meta.matchId,
        store,
        verdict.state.events,
        [],
      );
      if (
        cache !== null &&
        pipeline !== null &&
        history !== null &&
        headRevision >= 1
      ) {
        const checkpoint = recoveredCheckpoint(
          cache,
          pipeline,
          headRevision,
          verdict.state,
        );
        if (deferred === null) {
          await checkpoint.write();
        } else {
          // Fail closed here, where the inline write would fail: a head
          // slot already holding a row that is corrupt or attests
          // another history throws the same duplicate-checkpoint
          // error into this match's catch, before any host exists.
          await checkpoint.assertSlotAccepts();
          deferred.push({ matchId: meta.matchId, write: checkpoint.write });
        }
      }
      await registerRecoveredHost(hosts, store, meta, verdict.state);
    } catch (e) {
      logger.warn(`[MatchRecovery] failed to rebuild match ${meta.matchId}`, e);
      failed.push(meta.matchId);
      if (e instanceof AuthorityRecoveryBlockedError) {
        blocked.push({
          matchId: meta.matchId,
          reason: e.verdict.reason,
          evidence: e.verdict.evidence,
        });
      } else if (e instanceof UnreadableStoredEventError) {
        blocked.push({
          matchId: meta.matchId,
          reason: 'replay-failed',
          evidence: [e.message],
        });
      }
    }
  }

  // Completing a match must not orphan an unconsumed campaign handoff. Retry
  // only pending rows, without constructing sessions or hosts for finished games.
  if (store.listPendingOutcomeMatchIds) {
    let pending: readonly string[] = [];
    try {
      pending = await store.listPendingOutcomeMatchIds();
    } catch (error) {
      logger.warn(
        '[MatchRecovery] failed to enumerate pending completed outcomes',
        error,
      );
    }
    for (const pendingMatchId of pending) {
      if (matchId !== undefined && pendingMatchId !== matchId) continue;
      try {
        await publishDurableCombatOutcome(store, pendingMatchId);
      } catch (error) {
        logger.warn(
          `[MatchRecovery] failed to publish completed outcome ${pendingMatchId}`,
          error,
        );
        failed.push(pendingMatchId);
      }
    }
  }
  return result();
}
