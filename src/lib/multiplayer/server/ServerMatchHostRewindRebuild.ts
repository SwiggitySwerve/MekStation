/**
 * Live-session rebuild after a GM rewind COMMIT activates a branch.
 *
 * The commit module activates and freezes `committed`. It must not own
 * the engine. This sibling folds the ACTIVATED path (never the
 * untruncated match-store log), rebuilds InteractiveSession from the
 * host's journal seeds, replaces the live pointer, resets intent and
 * broadcast cursors, discards pre-rewind viewer deliveries, and only
 * then releases the 14.3 correction lease.
 *
 * Boot recovery reuses `tryFoldActivatedRewindBranch` — not
 * recoverActiveMatches / recover() — so an offline match plays from
 * the same truncated path on next start.
 *
 * Both read that path from the JOURNAL (U21): the candidate is anchored
 * to the journal's event at its base, and after the rewind the next
 * command lands on the candidate itself, where the match store has no
 * branch to answer from.
 *
 * The path reads take an explicit campaign read handle and default to the
 * global service, so a copy can be read with the same owner.
 * @spec openspec/specs/multiplayer-server/spec.md
 */

import type Database from 'better-sqlite3';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchJournalEnvelope } from '@/lib/multiplayer/server/MatchStreamJournalMirror';
import type {
  IGameEvent,
  IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  materializeBranchPath,
  resolveBranchPath,
} from '@/lib/events/journal/EventHistoryBranchResolver';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { readRecordedCatalogDesigns } from '@/lib/multiplayer/server/coopMissionAssignedDesign';
import { matchStreamRef } from '@/lib/multiplayer/server/history/GmCombatRewindPreview';
import { matchJournalBranchSegmentReader } from '@/lib/multiplayer/server/history/matchJournalBranchSegmentReader';
import { isLivePathBranchId } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { recoverServerInteractiveSession } from '@/lib/multiplayer/server/matchUnitBootstrap';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { isGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import { nowIso } from '@/types/multiplayer/Protocol';

export interface IRewindRebuildRequest {
  readonly branchId: string;
  readonly effectiveRevision: number;
  readonly effectiveGeneration: number;
}

/**
 * Narrow port so the host stays the engine owner. The sibling never
 * reaches into ServerMatchHost fields.
 */
export interface IRewindRebuildHost {
  readonly matchId: string;
  readonly store: IMatchStore;
  readonly journalRandomSeed: number;
  readonly journalDiceSeed: number;
  nowIso(): string;
  /** Current host capture: hydration never consumes it; live commands do. */
  d6(): number;
  reseedDice(diceSeed: number): void;
  replaceSession(session: InteractiveSession): void;
  /** After replaceSession only — a failed rebuild must not claim this. */
  setServedBranchId(branchId: string): void;
  resetIntentWindow(events: readonly IGameEvent[]): void;
  resetBroadcastCursor(sequence: number): void;
  discardViewerDeliveries(): void;
  markViewersForResync(playerIds: readonly string[]): void;
  setRewindReplayCeiling(sequence: number): void;
  /**
   * Replay the rebuilt stream to every socket attached now, each through
   * its own per-socket join path, marked as replacing its stream.
   */
  replayToAttachedViewers(): Promise<void>;
}

const REBUILD_LEASE_OWNER = (): string => `rewind-rebuild:${process.pid}`;

/**
 * Game events on the activated branch path through `throughRevision`,
 * in revision order, read from the journal: the parent prefix the
 * candidate inherited, then the candidate's own events. Each segment is
 * verified by the resolver. Asking the match store's getEvents(0) here
 * would fold the superseded tail. `db` is the campaign handle to read;
 * the default is the global service's. Only statements are prepared.
 */
export async function readActivatedBranchGameEvents(
  matchId: string,
  branchId: string,
  throughRevision: number,
  db: Database.Database = getSQLiteService().getDatabase(),
): Promise<readonly IGameEvent[]> {
  const branches = new SQLiteEventHistoryBranchStore(db);
  const path = resolveBranchPath(
    branches,
    matchStreamRef(matchId),
    branchId,
    throughRevision,
  );
  const materialized = await materializeBranchPath(
    matchJournalBranchSegmentReader(
      new SQLiteEventJournal<IMatchJournalEnvelope>(db),
    ),
    path,
  );
  const events: IGameEvent[] = [];
  for (const event of materialized) {
    if (!isGameEvent(event.payload)) {
      throw new Error(
        `Activated branch event '${event.eventId}' is not an IGameEvent`,
      );
    }
    events.push(event.payload);
  }
  return events;
}

/** The effective rewind path a restart folds, as read from one handle. */
export interface IActivatedRewindPath {
  readonly branchId: string;
  readonly effectiveGeneration: number;
  /** The effective branch's head revision; the store is cut here. */
  readonly throughRevision: number;
  readonly events: readonly IGameEvent[];
}

/**
 * The activated path on `db` when the effective head is off the live
 * path, else null. Reads only. The live-path test is the one below.
 */
export async function readActivatedRewindPath(
  db: Database.Database,
  matchId: string,
): Promise<IActivatedRewindPath | null> {
  const branches = new SQLiteEventHistoryBranchStore(db);
  const stream = matchStreamRef(matchId);
  const head = branches.readEffectiveHead(stream);
  if (head === null || isLivePathBranchId(head.branchId)) {
    return null;
  }
  const streamHead = readEffectiveStreamHead(db, branches, stream);
  const events = await readActivatedBranchGameEvents(
    matchId,
    head.branchId,
    streamHead.revision,
    db,
  );
  return {
    branchId: head.branchId,
    effectiveGeneration: head.effectiveGeneration,
    throughRevision: streamHead.revision,
    events,
  };
}

/** Boot fold result: the truncated session and the branch it serves. */
export interface IFoldedActivatedRewind {
  readonly session: IGameSession;
  readonly branchId: string;
}

/**
 * Fold the live effective candidate when a rewind has left the live
 * path. Null means "no rewind" — boot keeps the checkpoint door.
 * branchId is the folded head so recovery can mark the host as
 * serving that path (live intents name no branch).
 *
 * THE LIVE-PATH TEST IS THE SET, NOT `root` ALONE. S1's mirror installs
 * a mirrored stream's genesis head on the BASELINE branch (`main`), so
 * a healthy, never-rewound match reaches this function with a non-root
 * head. There is no activated path on a live-path head and no tail to
 * supersede; S4's ordinary recovery path owns those streams. Any other
 * head is folded from the journal through the stream's current head
 * revision, the candidate's own events included.
 */
export async function tryFoldActivatedRewindBranch(
  store: IMatchStore,
  matchId: string,
): Promise<IFoldedActivatedRewind | null> {
  const sqlite = getSQLiteService();
  if (!sqlite.isInitialized()) return null;
  const activated = await readActivatedRewindPath(
    sqlite.getDatabase(),
    matchId,
  );
  if (activated === null) return null;
  const session = foldMatchSession(matchId, activated.events);
  const { coopMission } = await store.getMatchMeta(matchId);
  if (coopMission?.assignedCatalogUnits !== undefined) {
    readRecordedCatalogDesigns(
      coopMission,
      new Map(session.units.map((unit) => [unit.id, unit.unitRef])),
    );
  }
  // Move the store tail here, not in commit. 15.2 checkpoint law is
  // unchanged: an old-head checkpoint is already unattested by digest
  // against this activated prefix.
  await supersedeActivatedTail(store, matchId, activated.throughRevision);
  return {
    session,
    branchId: activated.branchId,
  };
}

/**
 * Rebuild a live host on the activated branch: under the rebuild lease,
 * read the path through `effectiveRevision` from the journal, fold and recover
 * it, move the store tail aside, replace the session, claim the
 * branch, then reseed the dice and reset the intent window, broadcast
 * cursor, replay ceiling and viewer deliveries, mark the seats for
 * resync, and replay the rebuilt stream to the sockets attached now.
 */
export async function rebuildHostFromActivatedBranch(
  host: IRewindRebuildHost,
  input: IRewindRebuildRequest,
): Promise<void> {
  const held = holdRebuildLease(host.matchId, input);
  try {
    // Read before the tail moves: bound built-ins rebuild from assigned copies.
    const { coopMission } = await host.store.getMatchMeta(host.matchId);
    const events = await readActivatedBranchGameEvents(
      host.matchId,
      input.branchId,
      input.effectiveRevision,
    );
    const folded = foldMatchSession(host.matchId, events);
    // Inject the host's journal random seed into the recovered RNG without
    // mutating folded.config, so pre-rewind config (including absent seed)
    // stays identical across live rewind and post-restart recovery.
    const session = await recoverServerInteractiveSession(
      folded,
      undefined,
      () => host.d6(),
      coopMission,
      { randomSeed: host.journalRandomSeed },
    );
    // A refused assignment must leave the persisted and live sessions intact.
    await supersedeActivatedTail(
      host.store,
      host.matchId,
      input.effectiveRevision,
      host.nowIso(),
    );
    host.replaceSession(session);
    // Claim only after replaceSession returns — a throw above must
    // leave servedBranchId on the previous identity.
    host.setServedBranchId(input.branchId);
    host.reseedDice(host.journalDiceSeed);
    const last = events[events.length - 1];
    host.resetIntentWindow(events);
    // Broadcast cursor and replay ceiling are the rebuilt session's
    // last sequence so drain/assign start after the cut. The engine
    // numbers new events from that in-memory log. supersedeFrom has
    // already moved the store tail, so the next persist reuses the
    // cut sequence. Superseded bytes stay in sibling tables.
    const headSequence = last === undefined ? -1 : last.sequence;
    host.resetBroadcastCursor(headSequence);
    host.setRewindReplayCeiling(headSequence);
    host.discardViewerDeliveries();
    host.markViewersForResync(await seatedPlayerIds(host.store, host.matchId));
    // Players connected now must not wait for a rejoin to see the
    // rebuilt match. Every seat keeps its mark for its next join.
    await host.replayToAttachedViewers();
  } finally {
    if (held !== null) {
      releaseHeldLease(host.matchId, held);
    }
  }
}

/**
 * The branch the match stream's effective head names, or null when
 * the journal is not open or holds no head. A pending rebuild retries
 * only while this still names its branch.
 */
export function readEffectiveRewindBranchId(matchId: string): string | null {
  const sqlite = getSQLiteService();
  if (!sqlite.isInitialized()) return null;
  return (
    new SQLiteEventHistoryBranchStore(sqlite.getDatabase()).readEffectiveHead(
      matchStreamRef(matchId),
    )?.branchId ?? null
  );
}

/**
 * Acquire this rebuild's own lease, or null. Never adopt a live lease
 * someone else holds: the commit released its lease before the route
 * called the rebuild, so any live lease here belongs to a concurrent
 * correction, and releasing it would open that correction's stream.
 */
function holdRebuildLease(
  matchId: string,
  input: IRewindRebuildRequest,
): { readonly leaseId: string; readonly owner: string } | null {
  const sqlite = getSQLiteService();
  if (!sqlite.isInitialized()) return null;
  const db = sqlite.getDatabase();
  const stream = matchStreamRef(matchId);
  const branches = new SQLiteEventHistoryBranchStore(db);
  const leases = new SQLiteEventHistoryCorrectionLeaseStore(db, branches);
  const streamHead = readEffectiveStreamHead(db, branches, stream);
  try {
    const acquired = leases.acquireCorrectionLease({
      ...stream,
      owner: REBUILD_LEASE_OWNER(),
      actor: 'rewind-rebuild',
      reason: 'live session rebuild after combat rewind',
      ttlMs: 30_000,
      expectedBranchId: input.branchId,
      expectedRevision: input.effectiveRevision,
      expectedDigest: streamHead.digest,
      expectedGeneration: input.effectiveGeneration,
    });
    return { leaseId: acquired.leaseId, owner: acquired.owner };
  } catch {
    // Head moved or another owner holds the stream. Rebuild anyway;
    // the session must not stay on the superseded pointer.
    return null;
  }
}

function releaseHeldLease(
  matchId: string,
  held: { readonly leaseId: string; readonly owner: string },
): void {
  const sqlite = getSQLiteService();
  if (!sqlite.isInitialized()) return;
  const db = sqlite.getDatabase();
  const stream = matchStreamRef(matchId);
  const branches = new SQLiteEventHistoryBranchStore(db);
  const leases = new SQLiteEventHistoryCorrectionLeaseStore(db, branches);
  try {
    leases.releaseCorrectionLease(stream, held);
  } catch {
    // Already released or taken over — the stream is open or fenced
    // by its new owner. The rebuilt session is what matters.
  }
}

/**
 * revision = sequence + 1, so the first discarded store sequence
 * equals the kept through-revision. No-op on a store without the
 * method (dev adapters that have not grown it yet).
 */
async function supersedeActivatedTail(
  store: IMatchStore,
  matchId: string,
  throughRevision: number,
  at: string = nowIso(),
): Promise<void> {
  if (store.supersedeFrom == null) return;
  await store.supersedeFrom(matchId, throughRevision, at);
}

export async function seatedPlayerIds(
  store: IMatchStore,
  matchId: string,
): Promise<readonly string[]> {
  try {
    const meta = await store.getMatchMeta(matchId);
    // Array.from, not spread: this tsconfig target cannot iterate a Set.
    return Array.from(new Set([meta.hostPlayerId, ...meta.playerIds]));
  } catch {
    return [];
  }
}
