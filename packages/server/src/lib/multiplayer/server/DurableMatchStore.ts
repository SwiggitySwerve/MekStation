/**
 * DurableMatchStore — production `IMatchStore` backed by an embedded
 * transactional SQLite database (better-sqlite3).
 *
 * Per `harden-multiplayer-transport` design D1/D2: this implements the
 * existing `IMatchStore` interface UNCHANGED, so `ServerMatchHost`, the
 * REST routes, and the WebSocket upgrade handler depend only on
 * `IMatchStore` and are agnostic to which implementation is wired.
 * `InMemoryMatchStore` is kept verbatim as the dev-only fallback.
 *
 * File layout (frozen by design D2):
 *   - `mp_matches`  — one row per match holding the serialized
 *     `IMatchMeta` JSON blob, plus a denormalized `status` /
 *     `room_code` column for cheap server-side filtering and invite
 *     resolution.
 *   - `mp_match_events` — one row per live `(match_id, sequence)` holding
 *     the serialized `IGameEvent` JSON blob. PRIMARY KEY (match_id,
 *     sequence) so `mp_imported_legacy_events` can attach by that
 *     composite. A rewind MOVEs the discarded tail into
 *     `mp_match_events_superseded`; live reads see only this table.
 *     Each row also holds its place in the signed record
 *     (`DurableMatchStore.record.ts`).
 *
 * Key invariants (mirror of `IMatchStore`):
 *   - `appendEvent` is transactional all-or-nothing — a sequence
 *     collision rejects with `MatchStoreSequenceCollisionError` and
 *     leaves the store untouched.
 *   - `getEvents(matchId, fromSeq?)` returns events with
 *     `sequence >= fromSeq`, ordered ascending, with no gaps.
 *   - `closeMatch` is idempotent.
 *   - Finished matches and their replays stay until the player deletes
 *     them (`deleteFinishedMatch()`); `removeStaleLobbies()` removes only
 *     lobbies that never started.
 *
 * Why a separate DB file from `mekstation.db`: the multiplayer match
 * store has a very different write profile (hot `appendEvent` path) and
 * retention policy from the unit-vault / campaign tables. Keeping it in
 * its own file avoids WAL contention and lets a deploy nuke the match
 * store without touching campaign data.
 */

import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

import type { StreamRebuildRefusal } from '@/lib/events/journal/EventHistoryCommandAdmission';
import type {
  ICampaignSessionParticipantPort,
  IEventHistoryBranchPort,
  IHistoryBranchStoreReadiness,
  IParticipantDeliveryCursorPort,
} from '@/lib/events/storeCapabilityPorts';
import type { DoorRecordAnswer } from '@/lib/multiplayer/homeDoorGame';
import type {
  IMatchCommandBatch,
  IMatchCommandReceipt,
  MatchBatchAppendResult,
} from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type {
  IMatchJournalAuthorityBaseline,
  IMatchJournalAuthorityStarted,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import type {
  IIntactMatchPart,
  IMatchRecordState,
  IMatchRecordStretch,
  MatchRecordCatchUp,
  MatchRecordCheck,
  MatchRecordCopy,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { readDurableStreamRebuild } from '@/lib/events/journal/EventHistoryDurableRebuild';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournalWriter } from '@/lib/events/journal/SQLiteEventJournalWriter';
import { assertMatchDatabaseNotNewer } from '@/lib/multiplayer/server/assertMatchDatabaseNotNewer';
import { nextMatchSequenceAfter } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import {
  RoomCodeCollisionError,
  MatchNotFoundError,
  MatchStoreSequenceCollisionError,
  type IHomeGuestBook,
  type IMatchMeta,
  type IMatchMetaPatch,
  type IMatchCombatOutcomeOutbox,
  type IMatchPublication,
  type IMatchStore,
  type IMatchStreamRebuildStore,
  type JournalBatchRecovery,
  type MatchMetaUpdateResult,
  type IPublicationOutboxStore,
  type IViewerDeliveryAcknowledgement,
  type IViewerDeliveryRecord,
  type IViewerDeliveryStore,
} from '@/lib/multiplayer/server/IMatchStore';
import { isLivePathBranchId } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import {
  getCombatJournalAuthorityMode,
  recordProcessShadowComparison,
  verifyAppliedDigest,
} from '@/lib/multiplayer/server/matchJournalAuthority';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import { normalizeRoomCode } from '@/lib/p2p/roomCodes';
import {
  isSqliteUniqueConstraintError,
  sqliteConstraintMessage,
} from '@/services/persistence/sqliteConstraintErrors';
import { MATCH_ROOM_CODES_MIGRATION } from '@/services/persistence/SQLiteService.matchRoomCodes.migration';
import {
  GameEventType,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { assertMatchCreateStatus } from '@/types/multiplayer/MatchStatus';
import {
  prepareEventForSerialization,
  serializeEvent,
} from '@/utils/gameplay/gameEvents/serialization';
import { itemAt } from '@/utils/indexed';
import { logger } from '@/utils/logger';

import type { ICapabilityDatabaseHandle } from './durableCapabilityPorts';

import { bindDurableCapabilityPorts } from './durableCapabilityPorts';
import {
  COMMAND_RECEIPT_COLUMNS,
  anotherMatchHoldsCommand,
  readCommandReceipt,
  readLastCommandReceipt,
  readCommandReceipts,
  readSupersededCommand,
} from './DurableMatchStore.commandReceipts';
import {
  insertJournalAuthorityBaselineRow,
  JOURNAL_AUTHORITY_BASELINE_SCHEMA_SQL,
  readJournalAuthorityBaseline,
} from './DurableMatchStore.journalAuthorityBaseline';
import {
  createDurableLegacyImportStore,
  LEGACY_IMPORT_SCHEMA_SQL,
  readDurableImportedEventSources,
  readDurableLegacyImportMarker,
  type IImportedEventSourceRow,
} from './DurableMatchStore.legacyImport';
import {
  MatchRecordBook,
  migrateMatchRecords,
} from './DurableMatchStore.record';
import {
  MatchRecordExchange,
  type IAdoptedMatchRecord,
} from './DurableMatchStore.recordExchange';
import { MatchReplayMarks } from './DurableMatchStore.replays';
import {
  COMBAT_OUTCOME_COLUMNS,
  EVENTS_SUPERSEDED_TABLE,
  deleteSupersededRowsForMatches,
  migrateMatchStoreSupersession,
  supersedeMatchStoreFrom,
} from './DurableMatchStore.supersede';
import {
  insertViewerDeliveryRecord,
  selectViewerDeliveryRecords,
  VIEWER_DELIVERY_ACK_SCHEMA_SQL,
  VIEWER_DELIVERY_SCHEMA_SQL,
  selectViewerDeliveryAcknowledgement,
  upsertViewerDeliveryAcknowledgement,
} from './DurableMatchStore.viewerDelivery';
import {
  readActivatedBranchGameEvents,
  sameStoredEvents,
} from './history/activatedRewindPath';
import { matchStreamRef } from './history/GmCombatRewindPreview';
import { SqliteHomeGuestBook } from './homeGuestBook';
import {
  importLegacyMatchEvents,
  type IImportLegacyMatchEventsDeps,
  type ILegacyImportMarker,
  type LegacyEventImportResult,
} from './importLegacyMatchEvents';
import {
  CommittedMatchMirrorError,
  firstNonContiguousSequence,
  matchCommandFingerprint,
  matchesCommandFingerprint,
  commandRequestFields,
  matchesCommandRequest,
  reusesSupersededCommand,
} from './matchCommandBatch';
import {
  resolveMatchCommitExpectedRevision,
  storeExpectedRevision,
} from './matchCommitJournalHead';
import { lobbyMatchMeta, metaRevision, patchMatchMeta } from './matchRoomCodes';
import {
  mirrorMatchBatchToJournal,
  withoutUndefinedProperties,
} from './MatchStreamJournalMirror';
import { digestCommandPostState } from './ServerMatchHostDecision';

// =============================================================================
// Constants
// =============================================================================

/**
 * How long a lobby that never started stays after its last change before
 * `removeStaleLobbies` removes it. Finished and running matches have no age
 * limit.
 */
export const STALE_LOBBY_AGE_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Removes matches with all their rows. The foreign keys cascade from
 * `mp_matches`; the superseded rows are deleted by name as well. The caller
 * holds the transaction.
 */
function removeMatchRows(
  db: Database.Database,
  matchIds: readonly string[],
): void {
  deleteSupersededRowsForMatches(db, matchIds);
  const remove = db.prepare('DELETE FROM mp_matches WHERE match_id = ?');
  for (const matchId of matchIds) remove.run(matchId);
}

/**
 * Default on-disk location for the multiplayer match database.
 * Resolved lazily (not at module-eval time) so a test or deploy can
 * set `MULTIPLAYER_DB_PATH` before the first store is constructed.
 */
export function defaultDbPath(): string {
  return process.env.MULTIPLAYER_DB_PATH || './data/multiplayer-matches.db';
}

// =============================================================================
// Schema
// =============================================================================

const SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS mp_matches (
    match_id    TEXT PRIMARY KEY,
    status      TEXT NOT NULL,
    room_code   TEXT,
    created_at  TEXT NOT NULL,
    updated_at  TEXT NOT NULL,
    meta_json   TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS mp_match_events (
    match_id       TEXT NOT NULL,
    sequence       INTEGER NOT NULL,
    event_json     TEXT NOT NULL,
    PRIMARY KEY (match_id, sequence),
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS mp_command_receipts (
    ${COMMAND_RECEIPT_COLUMNS},
    PRIMARY KEY (match_id, command_id),
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_mp_command_receipts_command
    ON mp_command_receipts(command_id, match_id);

  CREATE TABLE IF NOT EXISTS mp_match_outbox (
    match_id       TEXT NOT NULL,
    sequence       INTEGER NOT NULL,
    command_id     TEXT NOT NULL,
    event_json     TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    published_at   TEXT,
    PRIMARY KEY (match_id, sequence),
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS mp_combat_outcome_outbox (
    match_id       TEXT PRIMARY KEY,
    ${COMBAT_OUTCOME_COLUMNS},
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS mp_journal_authority_started (
    match_id              TEXT NOT NULL PRIMARY KEY,
    command_id            TEXT NOT NULL,
    first_revision        INTEGER NOT NULL,
    last_revision         INTEGER NOT NULL,
    stream_type           TEXT NOT NULL CHECK (stream_type = 'match'),
    stream_id             TEXT NOT NULL,
    branch_id             TEXT NOT NULL,
    revision              INTEGER NOT NULL,
    digest                TEXT NOT NULL,
    effective_generation  INTEGER NOT NULL CHECK (effective_generation >= 1),
    committed_at          TEXT NOT NULL,
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );

  CREATE INDEX IF NOT EXISTS idx_mp_matches_status ON mp_matches(status);
  CREATE INDEX IF NOT EXISTS idx_mp_matches_room_code ON mp_matches(room_code);
  CREATE INDEX IF NOT EXISTS idx_mp_match_events_match ON mp_match_events(match_id, sequence);
  CREATE INDEX IF NOT EXISTS idx_mp_match_outbox_pending
    ON mp_match_outbox(match_id, published_at, sequence);
  CREATE INDEX IF NOT EXISTS idx_mp_combat_outcome_outbox_pending
    ON mp_combat_outcome_outbox(match_id, published_at);
`;

/** The lobbies `removeStaleLobbies` may remove; `?` is the age cutoff. */
const STALE_LOBBY_SQL = `
  SELECT match_id FROM mp_matches AS m
  WHERE status = 'lobby' AND updated_at < ?
    AND json_extract(meta_json, '$.coopCampaign') IS NULL
    AND json_extract(meta_json, '$.coopMission') IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM mp_match_events AS e
      WHERE e.match_id = m.match_id
        AND COALESCE(json_extract(e.event_json, '$.type'), '')
          NOT IN ('${GameEventType.GameCreated}', '${GameEventType.GameStarted}')
    )
    AND NOT EXISTS (
      SELECT 1 FROM ${EVENTS_SUPERSEDED_TABLE} AS s WHERE s.match_id = m.match_id
    )
    AND NOT EXISTS (
      SELECT 1 FROM mp_combat_outcome_outbox AS o WHERE o.match_id = m.match_id
    )
`;

// =============================================================================
// Row shapes
// =============================================================================

interface IJournalAuthorityStartedRow {
  readonly match_id: string;
  readonly command_id: string;
  readonly first_revision: number;
  readonly last_revision: number;
  readonly stream_type: 'match';
  readonly stream_id: string;
  readonly branch_id: string;
  readonly revision: number;
  readonly digest: string;
  readonly effective_generation: number;
  readonly committed_at: string;
}

function startedFrom(
  row: IJournalAuthorityStartedRow,
): IMatchJournalAuthorityStarted {
  return {
    matchId: row.match_id,
    commandId: row.command_id,
    firstRevision: row.first_revision,
    lastRevision: row.last_revision,
    head: {
      streamType: row.stream_type,
      streamId: row.stream_id,
      branchId: row.branch_id,
      revision: row.revision,
      digest: row.digest,
      effectiveGeneration: row.effective_generation,
    },
    committedAt: row.committed_at,
  };
}

interface IMatchRow {
  readonly match_id: string;
  readonly status: string;
  readonly room_code: string | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly meta_json: string;
}

interface IEventRow {
  readonly event_json: string;
}

interface IOutboxRow {
  readonly sequence: number;
  readonly command_id: string;
  readonly event_json: string;
  readonly created_at: string;
}

interface ICombatOutcomeOutboxRow {
  readonly outcome_id: string;
  readonly outcome_version: number;
  readonly outcome_json: string;
  readonly created_at: string;
  readonly published_at: string | null;
}

// =============================================================================
// Store
// =============================================================================

let failAtHeadUpdateForTests = false;
let failAtHeadUpdateOnce = false;
export type E2EFaultKind =
  | 'append-event-insert'
  | 'append-outbox-insert'
  | 'append-head-update'
  | 'process-exit-before-commit'
  | 'process-exit-after-commit'
  | 'correction-exit-after-source'
  | 'correction-exit-after-target-mint'
  | 'post-commit-send';

/**
 * Every fault kind the lever can arm. Append kinds follow batch
 * lifecycle; process-exit kinds kill the e2e process; correction-exit
 * kinds are the 17.4 crash windows (unit form throws, e2e form would
 * exit — `throwForE2EFault` does not call `process.exit`);
 * post-commit-send throws once at one per-viewer live send.
 * LAW-40: a new union member without a list entry is a length drift.
 */
export const E2E_FAULT_KINDS: readonly E2EFaultKind[] = [
  'append-event-insert',
  'append-outbox-insert',
  'append-head-update',
  'process-exit-before-commit',
  'process-exit-after-commit',
  'correction-exit-after-source',
  'correction-exit-after-target-mint',
  'post-commit-send',
];

/**
 * The session an arm belongs to (umbrella finding #72).
 *
 * The catalog header governing E2E-61..70 and design D9 both require every
 * fault seam to carry "explicit session scope"; this lever carried none,
 * so an arm was process-wide and the next batch append on ANY match
 * consumed it. A fault that cannot say which session it belongs to cannot
 * be used by a pack that arms several faults across several tests.
 */
export interface IE2EFaultScope {
  readonly matchId: string;
}

/**
 * Run-scoped sentinel root. The paths under it used to be fixed and
 * repo-relative (`data/.e2e-fault-append-head-update`), which made an
 * aborted run's leftover sentinel indistinguishable from this run's - a
 * live landmine for whoever ran next. Keying on the Playwright run id
 * makes a foreign run's sentinel visibly foreign, and makes the
 * start-up sweep below able to tell the difference.
 */
export const E2E_FAULT_SENTINEL_ROOT = 'data/.e2e-fault';

/** The current run id, or null when nothing identifies this run. */
function currentE2ERunId(): string | null {
  const runId = process.env.PLAYWRIGHT_E2E_RUN_ID;
  return runId && runId.length > 0 ? runId : null;
}

/** Sentinel path for one kind in one run, or null without a run id. */
export function e2eFaultSentinelPath(
  kind: E2EFaultKind,
  runId: string | null = currentE2ERunId(),
): string | null {
  return runId ? path.join(E2E_FAULT_SENTINEL_ROOT, runId, kind) : null;
}

const armedE2EFaults: Record<E2EFaultKind, IE2EFaultScope | null> = {
  'append-event-insert': null,
  'append-outbox-insert': null,
  'append-head-update': null,
  'process-exit-before-commit': null,
  'process-exit-after-commit': null,
  'correction-exit-after-source': null,
  'correction-exit-after-target-mint': null,
  'post-commit-send': null,
};
let exitProcessForE2EFault: (code: number) => void = process.exit;

/**
 * Cross-module-graph one-shot arm. The e2e fault route runs in Next's
 * bundle while the socket host's store lives in the tsx graph - two
 * module graphs, two copies of the flags above (the same split that
 * once left the socket path's SQLite singleton uninitialized). A
 * sentinel file is graph-agnostic; it carries its scope as its contents,
 * is consumed (unlinked) at the failure point, and the stat only ever
 * runs in e2e mode.
 */
function readSentinelScope(sentinel: string): IE2EFaultScope | null {
  try {
    const raw = fs.readFileSync(sentinel, 'utf-8');
    const parsed = JSON.parse(raw) as { matchId?: unknown };
    return typeof parsed.matchId === 'string'
      ? { matchId: parsed.matchId }
      : null;
  } catch {
    // An unreadable or unparseable sentinel names no session, and a
    // fault that cannot name its session must not fire.
    return null;
  }
}

/** Write one run-scoped sentinel carrying its session scope. */
export function _writeE2EFaultSentinel(
  kind: E2EFaultKind,
  scope: IE2EFaultScope,
): void {
  const sentinel = e2eFaultSentinelPath(kind);
  if (!sentinel) return;
  fs.mkdirSync(path.dirname(sentinel), { recursive: true });
  fs.writeFileSync(
    sentinel,
    JSON.stringify({
      matchId: scope.matchId,
      armedAt: new Date().toISOString(),
    }),
  );
}

function consumeSentinelFault(kind: E2EFaultKind, matchId: string): boolean {
  if (process.env.NEXT_PUBLIC_E2E_MODE !== 'true') return false;
  try {
    const sentinel = e2eFaultSentinelPath(kind);
    if (!sentinel || !fs.existsSync(sentinel)) return false;
    // Scope is checked BEFORE the unlink: a fault armed for another match
    // must still be waiting when that match arrives, not burned by this
    // one. Consuming first and comparing after would silently disarm it.
    const scope = readSentinelScope(sentinel);
    if (!scope || scope.matchId !== matchId) return false;
    fs.unlinkSync(sentinel);
    return true;
  } catch {
    return false;
  }
}

function consumeE2EFault(kind: E2EFaultKind, matchId: string): boolean {
  // Evaluate EVERY arm - the route arms both the module map and the
  // cross-graph sentinel, and one fault must consume them together or
  // the survivor fires a second time (the short-circuit bug, twice).
  const armedInGraph = armedE2EFaults[kind];
  const graphFired = armedInGraph?.matchId === matchId;
  if (graphFired) armedE2EFaults[kind] = null;
  const sentinelFired = consumeSentinelFault(kind, matchId);
  return graphFired || sentinelFired;
}

export function _armE2EFaultOnce(
  kind: E2EFaultKind,
  scope: IE2EFaultScope,
): void {
  armedE2EFaults[kind] = scope;
}

export function _isE2EFaultArmed(kind: E2EFaultKind): boolean {
  const sentinel = e2eFaultSentinelPath(kind);
  return (
    armedE2EFaults[kind] !== null ||
    (sentinel !== null && fs.existsSync(sentinel))
  );
}

/**
 * Delete every fault sentinel that does NOT belong to the current run,
 * returning how many were cleared. Called at server start so an aborted
 * run cannot arm the next one; never touches the current run's own
 * sentinels, and does nothing at all outside e2e mode.
 */
export function clearStaleE2EFaultSentinels(): number {
  if (process.env.NEXT_PUBLIC_E2E_MODE !== 'true') return 0;
  const keep = currentE2ERunId();
  let cleared = 0;
  try {
    for (const entry of fs.readdirSync(E2E_FAULT_SENTINEL_ROOT)) {
      if (entry === keep) continue;
      fs.rmSync(path.join(E2E_FAULT_SENTINEL_ROOT, entry), {
        recursive: true,
        force: true,
      });
      cleared += 1;
    }
  } catch {
    // No sentinel root is the normal case: nothing stale to clear.
  }
  return cleared;
}

/** Test-only: replace the fatal process-exit boundary with an observable seam. */
export function _setE2EFaultProcessExitForTests(
  exit: (code: number) => void,
): void {
  exitProcessForE2EFault = exit;
}

/** Test-only: restore all one-shot e2e arms and their process-exit seam. */
export function _resetE2EFaultsForTests(): void {
  for (const kind of E2E_FAULT_KINDS) {
    armedE2EFaults[kind] = null;
    const sentinel = e2eFaultSentinelPath(kind);
    try {
      if (sentinel) fs.unlinkSync(sentinel);
    } catch {
      // A missing sentinel is already reset.
    }
  }
  failAtHeadUpdateOnce = false;
  exitProcessForE2EFault = process.exit;
}

/** Exit at an e2e-only failure boundary after consuming its one-shot arm. */
export function exitForE2EFault(kind: E2EFaultKind, matchId: string): void {
  if (!consumeE2EFault(kind, matchId)) return;
  exitProcessForE2EFault(1);
  throw new Error(`test-${kind}`);
}

/**
 * Unit form of a correction-exit kind: consume both arms (in-graph +
 * sentinel) at the firing point, then throw. The e2e form of these
 * kinds would `process.exit` the way `process-exit-*` does via
 * `exitForE2EFault`. That is not wired here so a jest worker can
 * observe the crash window and retry.
 */
export function throwForE2EFault(kind: E2EFaultKind, matchId: string): void {
  if (!consumeE2EFault(kind, matchId)) return;
  throw new Error(`test-${kind}`);
}

/**
 * WHAT: consume the one-shot post-commit send arm and throw.
 * WHY: ServerMatchHostEvents must fail exactly one per-viewer live
 * send when armed, without adding a participant field to the
 * match-scoped lever.
 */
export function throwForPostCommitSendFault(matchId: string): void {
  throwForE2EFault('post-commit-send', matchId);
}

/** Test-only: crash the batch transaction at the head-update statement. */
export function _setFailAtHeadUpdateForTests(fail: boolean): void {
  failAtHeadUpdateForTests = fail;
}

/**
 * Whether a head-update fault is currently armed (introspection).
 *
 * `_armFailAtHeadUpdateOnce` used to sit here as an UNSCOPED arm with no
 * callers left. It is deleted rather than updated: leaving a
 * scope-free way to arm the lever would reopen finding #72 from inside
 * the module that just closed it.
 */
export function _isFailAtHeadUpdateArmed(): boolean {
  return (
    failAtHeadUpdateOnce ||
    failAtHeadUpdateForTests ||
    _isE2EFaultArmed('append-head-update')
  );
}

export interface IDurableMatchStoreOptions {
  /**
   * On-disk path for the SQLite file. Defaults to
   * `MULTIPLAYER_DB_PATH` env var or `./data/multiplayer-matches.db`.
   * Pass `':memory:'` for an ephemeral store (used by the contract test
   * suite so it never touches disk).
   */
  readonly path?: string;
  /**
   * Campaign-database handle. Branch, participant, and cursor tables
   * live in SQLiteService (mekstation.db), never this store's match
   * file. A getter so construction does not open that database unless
   * a capability method actually runs.
   */
  readonly capabilityDb?: () => Database.Database;
}

export class DurableMatchStore
  implements
    IMatchStore,
    IMatchStreamRebuildStore,
    IPublicationOutboxStore,
    IViewerDeliveryStore
{
  // Port members are assigned at construction by bindDurableCapabilityPorts; declare keeps them on the type with no runtime emit and no class/interface merge.
  declare isCapabilityDbAvailable: IHistoryBranchStoreReadiness['isCapabilityDbAvailable'];
  declare capabilityDatabase: ICapabilityDatabaseHandle['capabilityDatabase'];
  declare readBranch: IEventHistoryBranchPort['readBranch'];
  declare requireBranch: IEventHistoryBranchPort['requireBranch'];
  declare readEffectiveHead: IEventHistoryBranchPort['readEffectiveHead'];
  declare requireEffectiveHead: IEventHistoryBranchPort['requireEffectiveHead'];
  declare createBranch: IEventHistoryBranchPort['createBranch'];
  declare transitionBranchStatus: IEventHistoryBranchPort['transitionBranchStatus'];
  declare bindCampaignSessionParticipant: ICampaignSessionParticipantPort['bindCampaignSessionParticipant'];
  declare activeCampaignSessionMembership: ICampaignSessionParticipantPort['activeCampaignSessionMembership'];
  declare isActiveCampaignGm: ICampaignSessionParticipantPort['isActiveCampaignGm'];
  declare campaignHasAnyActiveSeat: ICampaignSessionParticipantPort['campaignHasAnyActiveSeat'];
  declare isActiveCampaignSeat: ICampaignSessionParticipantPort['isActiveCampaignSeat'];
  declare listActiveCampaignSessionParticipants: ICampaignSessionParticipantPort['listActiveCampaignSessionParticipants'];
  declare revokeCampaignSessionParticipant: ICampaignSessionParticipantPort['revokeCampaignSessionParticipant'];
  declare isRevokedCampaignSessionParticipant: ICampaignSessionParticipantPort['isRevokedCampaignSessionParticipant'];
  declare readParticipantDeliveryCursor: IParticipantDeliveryCursorPort['readParticipantDeliveryCursor'];
  declare recordParticipantAcknowledgement: IParticipantDeliveryCursorPort['recordParticipantAcknowledgement'];

  private readonly db: Database.Database;
  private readonly record: MatchRecordBook;
  private readonly exchange: MatchRecordExchange;
  readonly homeGuests: IHomeGuestBook;
  /** Which finished matches the Replay Library already has. */
  readonly replayMarks: MatchReplayMarks;

  /**
   * Open (and migrate) the SQLite-backed match store. The constructor
   * is synchronous — `better-sqlite3` is a synchronous-class embedded
   * store so `IMatchStore`'s async surface is satisfied trivially via
   * `Promise.resolve`, and the hot `appendEvent` path is a local
   * synchronous write wrapped in a transaction.
   */
  constructor(options: IDurableMatchStoreOptions = {}) {
    const dbPath = options.path ?? defaultDbPath();
    if (dbPath !== ':memory:') {
      const dir = path.dirname(dbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      // Before anything opens the file for writing.
      assertMatchDatabaseNotNewer(dbPath);
    }
    this.db = new Database(dbPath);
    // WAL mode keeps reads non-blocking during the hot append path.
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('foreign_keys = ON');
    this.db.exec(SCHEMA_SQL);
    // Synchronous: MatchRecovery/CampaignHostRegistry cannot observe legacy codes.
    MATCH_ROOM_CODES_MIGRATION.up(this.db);
    this.db.exec(LEGACY_IMPORT_SCHEMA_SQL);
    this.db.exec(VIEWER_DELIVERY_SCHEMA_SQL);
    this.db.exec(VIEWER_DELIVERY_ACK_SCHEMA_SQL);
    this.db.exec(JOURNAL_AUTHORITY_BASELINE_SCHEMA_SQL);
    // Preserve the live primary keys referenced by the legacy importer.
    migrateMatchStoreSupersession(this.db);
    migrateMatchRecords(this.db, ['mp_match_events', EVENTS_SUPERSEDED_TABLE]);
    this.record = new MatchRecordBook(this.db);
    this.exchange = new MatchRecordExchange(this.db, this.record);
    this.homeGuests = new SqliteHomeGuestBook(this.db);
    this.replayMarks = new MatchReplayMarks(this.db);
    // Capability tables are not in this.db — see durableCapabilityPorts.
    bindDurableCapabilityPorts(this, options);
  }

  /**
   * Copy a retained legacy log into this match's event table. See
   * `importLegacyMatchEvents` — the bulk path, not `appendCommandBatch`.
   */
  importLegacyEvents = (
    input: Omit<IImportLegacyMatchEventsDeps, 'store'>,
  ): LegacyEventImportResult =>
    importLegacyMatchEvents({
      ...input,
      store: createDurableLegacyImportStore(this.db),
    });

  getLegacyImportMarker = (matchId: string): ILegacyImportMarker | null =>
    readDurableLegacyImportMarker(this.db, matchId);

  getImportedEventSources = (
    matchId: string,
  ): readonly IImportedEventSourceRow[] =>
    readDurableImportedEventSources(this.db, matchId);

  getJournalAuthorityBaseline = (
    matchId: string,
  ): IMatchJournalAuthorityBaseline | null =>
    readJournalAuthorityBaseline(this.db, matchId);

  insertJournalAuthorityBaseline = (
    baseline: IMatchJournalAuthorityBaseline,
  ): void => insertJournalAuthorityBaselineRow(this.db, baseline);

  /**
   * Whether a correction lease is rebuilding this match's history.
   *
   * `this.db` is deliberately NOT passed. The branch and lease tables
   * live in `SQLiteService`'s database, not this store's own file — see
   * `EventHistoryDurableRebuild` for the measurement. The capability is
   * still implemented HERE, which is what makes it structural: a store
   * with no database at all cannot answer it, and says so by not having
   * the method.
   */
  readMatchStreamRebuild = (matchId: string): StreamRebuildRefusal | null =>
    readDurableStreamRebuild({ streamType: 'match', streamId: matchId });

  createMatch = async (
    meta: IMatchMeta,
    initialEvents: readonly IGameEvent[] = [],
  ): Promise<string> => {
    const existing = this.db
      .prepare('SELECT match_id FROM mp_matches WHERE match_id = ?')
      .get(meta.matchId);
    if (existing) {
      throw new Error(
        `Match already exists in store: ${meta.matchId} (call createMatch with a fresh id)`,
      );
    }
    assertMatchCreateStatus(meta.status);
    meta = lobbyMatchMeta(meta);
    // A match's invite code only resolves while it is in `lobby`
    // status — mirror `InMemoryMatchStore`'s indexing rule.
    const indexedRoomCode = meta.roomCode ?? null;
    const insertMatch = this.db.prepare(
      `INSERT INTO mp_matches
           (match_id, status, room_code, created_at, updated_at, meta_json)
         VALUES (?, ?, ?, ?, ?, ?)`,
    );
    const insertEvent = this.db.prepare(
      'INSERT INTO mp_match_events (match_id, sequence, event_json) VALUES (?, ?, ?)',
    );
    this.db.transaction(() => {
      try {
        insertMatch.run(
          meta.matchId,
          meta.status,
          indexedRoomCode,
          meta.createdAt,
          meta.updatedAt,
          JSON.stringify(meta),
        );
      } catch (error) {
        throwRoomCodeWriteError(error, indexedRoomCode);
      }
      for (const event of initialEvents) {
        insertEvent.run(
          meta.matchId,
          event.sequence,
          serializeEvent(event, 'match-broadcast'),
        );
      }
      this.record.open(meta.matchId);
    })();
    return meta.matchId;
  };

  /**
   * Append one command's events atomically (PR 1, tasks 1.1-1.2).
   *
   * Everything happens inside ONE SQLite transaction: the identity
   * lookup, the revision check, every event INSERT, the receipt, and the
   * `updated_at` bump. That is what gives the command a boundary - a
   * failure anywhere rolls the whole thing back, so no reader ever sees
   * a command that half happened.
   *
   * Order inside the transaction is deliberate. Identity is checked
   * FIRST, because a retry that arrives after someone else moved the
   * stream is still a retry, and reporting it as a revision conflict
   * would send the caller off to rebuild state it already has.
   */
  appendCommandBatch = async (
    matchId: string,
    batch: IMatchCommandBatch,
  ): Promise<MatchBatchAppendResult> => {
    const match = this.getMatchRow(matchId);
    if (!match) throw new MatchNotFoundError(matchId);
    if (batch.events.length === 0) {
      // An empty batch would commit a receipt for a command that did
      // nothing, and a later retry would then "succeed" having still
      // done nothing.
      return { kind: 'empty-batch' };
    }
    const offending = firstNonContiguousSequence(batch);
    if (offending !== null) {
      return {
        kind: 'non-contiguous',
        expectedRevision: batch.expectedRevision,
        offendingSequence: offending,
      };
    }

    const fingerprint = matchCommandFingerprint(batch);
    const committedAt = new Date().toISOString();
    let duplicateEvents: readonly IGameEvent[] | null = null;

    const tx = this.db.transaction((): MatchBatchAppendResult => {
      const receipt = readCommandReceipt(this.db, matchId, batch.commandId);
      if (receipt) {
        const stored = this.db
          .prepare(
            `SELECT event_json AS eventJson FROM mp_match_events
             WHERE match_id = ? AND sequence BETWEEN ? AND ?
             ORDER BY sequence`,
          )
          .all(matchId, receipt.firstRevision, receipt.lastRevision) as {
          readonly eventJson: string;
        }[];
        const storedEvents = stored.map(
          (row) => JSON.parse(row.eventJson) as IGameEvent,
        );
        const sameJournalIdentity =
          receipt.expectedPostStateDigest ===
            (batch.expectedPostStateDigest ?? null) &&
          storedEvents.length === batch.events.length &&
          batch.events.every(
            (event, index) =>
              canonicalizeJsonV1(
                withoutUndefinedProperties(
                  prepareEventForSerialization(event, 'match-broadcast'),
                ),
              ) === canonicalizeJsonV1(storedEvents[index]),
          );
        // Keep the persisted fingerprint format stable, but close over
        // fields the journal identity also consumes (full events + digest).
        if (
          matchesCommandFingerprint(receipt.fingerprint, batch) &&
          matchesCommandRequest(receipt, batch) &&
          sameJournalIdentity
        ) {
          duplicateEvents = storedEvents;
          return { kind: 'duplicate-command', receipt };
        }
        return { kind: 'integrity-conflict', commandId: batch.commandId };
      }

      // Inside the transaction and before the head check: a rewind
      // archived this command, and committing it again would write a new
      // batch on the replacement branch under an id the journal already
      // holds. Refused before any write, so nothing needs mirroring.
      if (
        reusesSupersededCommand(
          readSupersededCommand(this.db, matchId, batch.commandId),
          batch,
        )
      ) {
        return {
          kind: 'integrity-conflict',
          commandId: batch.commandId,
          superseded: true,
        };
      }

      // A second writer may have reserved the id since admission. A
      // global journal collision must never commit even the first file.
      if (
        batch.journalAuthorityCommand &&
        this.journalCommandIdTaken(matchId, batch.commandId)
      ) {
        return {
          kind: 'integrity-conflict',
          commandId: batch.commandId,
          journalIdTaken: true,
        };
      }

      // Live head only. The superseded tail lives in the sibling
      // table, so MAX here is the prefix (or the new extension). The
      // "+ 1" that used to live in this SQL is the SAME off-by-one the
      // journal side carries (revision = sequence + 1), so it is read
      // as a raw MAX here and named by `nextMatchSequenceAfter` - a
      // reader of this file alone used to have no way to learn that.
      const head = this.db
        .prepare(
          `SELECT MAX(sequence) AS lastLiveSequence
           FROM mp_match_events
           WHERE match_id = ?`,
        )
        .get(matchId) as { lastLiveSequence: number | null };
      const next = nextMatchSequenceAfter(head.lastLiveSequence);
      if (next !== batch.expectedRevision) {
        return {
          kind: 'revision-conflict',
          expectedRevision: batch.expectedRevision,
          actualRevision: next,
        };
      }

      const insertEvent = this.db.prepare(
        `INSERT INTO mp_match_events (match_id, sequence, event_json)
         VALUES (?, ?, ?)`,
      );
      // The publication row goes down beside its event, inside this
      // same transaction (umbrella task 7.1). Writing it afterwards
      // would leave a window where the event is committed and nothing
      // durable says anyone still has to be told about it - the hole
      // `Commit Precedes Recipient Publication` names. The contract
      // suite fails this INSERT on its own and asserts the events came
      // down with it, so a later move out of here is noticed.
      const insertOutbox = this.db.prepare(
        `INSERT INTO mp_match_outbox
           (match_id, sequence, command_id, event_json, created_at, published_at)
         VALUES (?, ?, ?, ?, ?, NULL)`,
      );
      // E2E-63's letter names three failure points - "a middle event, head
      // update, or outbox insert" - and only the head update existed
      // (finding #75). The two below are the other two, fired at the
      // MIDDLE of the batch so a partial write is genuinely attempted:
      // failing the first event would prove only that an empty
      // transaction rolls back, which is not what the scenario claims.
      // An index loop rather than `.entries()`: this tsconfig's target
      // rejects iterating an array iterator without `downlevelIteration`.
      const middleIndex = Math.floor(batch.events.length / 2);
      for (let index = 0; index < batch.events.length; index += 1) {
        const event = itemAt(batch.events, index);
        const eventJson = serializeEvent(event, 'match-broadcast');
        if (
          index === middleIndex &&
          consumeE2EFault('append-event-insert', matchId)
        ) {
          throw new Error('test-append-event-insert');
        }
        insertEvent.run(matchId, event.sequence, eventJson);
        if (
          index === middleIndex &&
          consumeE2EFault('append-outbox-insert', matchId)
        ) {
          // Deliberately AFTER its own event insert: this is the window
          // the outbox exists to close - an event durable with nothing
          // durable saying anyone still has to be told about it.
          throw new Error('test-append-outbox-insert');
        }
        insertOutbox.run(
          matchId,
          event.sequence,
          batch.commandId,
          eventJson,
          committedAt,
        );
      }
      this.record.seal(matchId);
      const first = itemAt(batch.events, 0).sequence;
      const last = itemAt(batch.events, batch.events.length - 1).sequence;
      this.db
        .prepare(
          `INSERT INTO mp_command_receipts
             (match_id, command_id, actor_id, first_revision, last_revision,
              event_count, fingerprint, post_digest, committed_at,
              intent_fingerprint, served_branch_id)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          matchId,
          batch.commandId,
          batch.actorId,
          first,
          last,
          batch.events.length,
          fingerprint,
          batch.expectedPostStateDigest ?? null,
          committedAt,
          batch.intentFingerprint ?? null,
          batch.servedBranchId ?? null,
        );
      // Umbrella 3.2's named crash seam: die between the receipt insert
      // and the head update, proving the transaction takes everything
      // above down with it. Test-only, same pattern as the other seams.
      // Evaluate EVERY arm before deciding - the route arms both the
      // module flag and the cross-graph sentinel, and one fault must
      // consume them together or the survivor fires a second time.
      exitForE2EFault('process-exit-before-commit', matchId);
      const armedOnce = failAtHeadUpdateOnce;
      const armedFault = consumeE2EFault('append-head-update', matchId);
      if (failAtHeadUpdateForTests || armedOnce || armedFault) {
        failAtHeadUpdateOnce = false;
        throw new Error('test-crash-at-head-update');
      }
      this.db
        .prepare(`UPDATE mp_matches SET updated_at = ? WHERE match_id = ?`)
        .run(committedAt, matchId);
      if (batch.journalAuthorityStarted) {
        const already = this.db
          .prepare(
            `SELECT 1 FROM mp_journal_authority_started WHERE match_id = ?`,
          )
          .get(matchId);
        if (already) {
          throw new Error('journal-authority-started already exists');
        }
        const fact = batch.journalAuthorityStarted;
        this.db
          .prepare(
            `INSERT INTO mp_journal_authority_started
               (match_id, command_id, first_revision, last_revision,
                stream_type, stream_id, branch_id, revision, digest,
                effective_generation, committed_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          )
          .run(
            matchId,
            fact.commandId,
            fact.firstRevision,
            fact.lastRevision,
            fact.head.streamType,
            fact.head.streamId,
            fact.head.branchId,
            fact.head.revision,
            fact.head.digest,
            fact.head.effectiveGeneration,
            committedAt,
          );
      }
      if (batch.combatOutcome) {
        const already = this.db
          .prepare(`SELECT 1 FROM mp_combat_outcome_outbox WHERE match_id = ?`)
          .get(matchId);
        if (already) {
          throw new Error('combat-outcome already exists');
        }
        const outcome = batch.combatOutcome;
        this.db
          .prepare(
            `INSERT INTO mp_combat_outcome_outbox
               (match_id, outcome_id, outcome_version, outcome_json, created_at, published_at)
             VALUES (?, ?, ?, ?, ?, NULL)`,
          )
          .run(
            matchId,
            outcome.outcomeId,
            outcome.outcomeVersion,
            JSON.stringify(outcome.outcome),
            committedAt,
          );
      }
      return {
        kind: 'committed',
        receipt: {
          commandId: batch.commandId,
          actorId: batch.actorId,
          matchId,
          firstRevision: first,
          lastRevision: last,
          eventCount: batch.events.length,
          fingerprint,
          expectedPostStateDigest: batch.expectedPostStateDigest ?? null,
          committedAt,
          ...commandRequestFields(batch),
        },
      };
    });

    const result = tx();
    if (result.kind === 'integrity-conflict') {
      // A superseded reuse wrote nothing and left store and journal in
      // agreement, so it is a stale request, not a mirror tripwire.
      if (
        !result.superseded &&
        !result.journalIdTaken &&
        getCombatJournalAuthorityMode() !== 'off'
      ) {
        this.recordMirrorFailure(batch, 'command-identity-conflict');
      }
      return result;
    }
    if (result.kind === 'committed') {
      await this.mirrorCommittedBatch(matchId, batch);
    }
    if (result.kind === 'duplicate-command') {
      if (
        result.receipt.servedBranchId !== undefined &&
        batch.journalAuthorityCommand
      ) {
        const recovery = await this.recoverJournalBatches(
          matchId,
          result.receipt.servedBranchId,
        );
        if (recovery.kind === 'blocked')
          throw new CommittedMatchMirrorError(
            recovery.evidence.join(', '),
            recovery.retryable === true,
          );
        return result;
      }
      await this.mirrorCommittedBatch(
        matchId,
        {
          ...batch,
          actorId: result.receipt.actorId,
          expectedRevision: result.receipt.firstRevision,
          events: duplicateEvents!,
          expectedPostStateDigest: result.receipt.expectedPostStateDigest,
        },
        true,
      );
    }
    return result;
  };

  private recordMirrorFailure = (
    batch: IMatchCommandBatch,
    reason: string,
  ): string => {
    const failure = `journal-mirror:${reason}`;
    recordProcessShadowComparison({
      intentId: batch.commandId,
      equal: false,
      eventCountLive: batch.events.length,
      eventCountShadow: 0,
      liveDigest: batch.expectedPostStateDigest ?? '',
      shadowDigest: '',
      reason: failure,
    });
    return failure;
  };

  /**
   * Mirror a committed batch into the journal (S1 of the combat
   * cutover). Deliberately AFTER `tx()`: the journal lives in the
   * campaign file and cannot join this transaction. Shadow mode records
   * failures diagnostically; enabled mode throws so the host fails the
   * already-durable command closed and can heal it on an exact retry.
   */
  private mirrorCommittedBatch = async (
    matchId: string,
    batch: IMatchCommandBatch,
    retry = false,
  ): Promise<void> => {
    const mode = getCombatJournalAuthorityMode();
    if (mode === 'off') return;
    let reason: string;
    let retryable = true;
    try {
      // Method presence is not an open database: a process that never
      // initialized SQLiteService has the ports bound and would throw.
      if (!this.isCapabilityDbAvailable()) {
        reason = 'capability-db-unavailable';
      } else {
        const db = this.capabilityDatabase();
        // The journal has no head, yet this order is not the first of the
        // battle: mirroring it would start a history in the middle.
        if (
          mode === 'enabled' &&
          batch.expectedRevision > 0 &&
          readEffectiveStreamHead(
            db,
            new SQLiteEventHistoryBranchStore(db),
            matchStreamRef(matchId),
          ).revision === 0
        ) {
          // A battle never admitted to the journal is played without one,
          // whoever gives the order. An admitted one must first recover its
          // opening, which the retry of this command does.
          if (
            !batch.journalAuthorityCommand ||
            this.getJournalAuthorityBaseline(matchId) === null
          )
            return;
          throw new Error('journal-opening-missing');
        }
        // An exact store retry must offer the original expectation so
        // the journal recognises its command identity if the first
        // mirror committed before a post-commit failure.
        const expected = retry
          ? batch.servedBranchId === undefined
            ? storeExpectedRevision(batch.expectedRevision)
            : {
                kind: 'journal' as const,
                expectedRevision: batch.expectedRevision,
              }
          : resolveMatchCommitExpectedRevision(
              db,
              matchId,
              batch.expectedRevision,
            );
        const mirrored = await mirrorMatchBatchToJournal(db, {
          matchId,
          commandId: batch.commandId,
          actorId: batch.actorId,
          expected,
          ...(batch.servedBranchId === undefined
            ? {}
            : { servedBranchId: batch.servedBranchId }),
          events: batch.events,
          expectedPostStateDigest: batch.expectedPostStateDigest,
        });
        if (mirrored.kind === 'mirrored') return;
        reason = mirrored.kind;
        retryable = false;
      }
    } catch (error) {
      reason = error instanceof Error ? error.message : 'mirror failed';
    }
    const failure = this.recordMirrorFailure(batch, reason);
    if (mode === 'enabled' && batch.journalAuthorityCommand) {
      throw new CommittedMatchMirrorError(failure, retryable);
    }
  };

  /**
   * Seed a freshly created match's journal stream from its opening
   * events (task 1.7 preparation, S7-a).
   *
   * WHY THE CREATE PATH NEEDED ITS OWN CALL. `ServerMatchHost.create`
   * persists `GameCreated` + `GameStarted` through `appendEvent`, one
   * at a time, which is not the batch boundary `mirrorCommittedBatch`
   * hooks. The journal therefore stayed empty until the first COMMAND
   * batch — and at mode 'enabled' that batch's expected revision comes
   * from the head, so it would have landed at revision 1 with the
   * opening prefix silently absent. S6's receipt names this as the
   * ordering constraint on any cutover: seeding precedes the flip.
   *
   * NO NEW EVENT TYPE AND NO INVENTED PREFIX. What is mirrored is the
   * engine's own opening events, at the revision an empty journal
   * expects, under one deterministic command id. A match that already
   * exists is NOT retro-seeded by this or any other call: it has no
   * journal row, and `deriveMatchJournalAuthorityStartedHead` reports
   * that rather than inventing the history it never saw.
   *
   * Reuses the commit path's mirror wholesale so the mode gate, the
   * capability check, the expected-revision consult and the shadow
   * tripwire are one implementation rather than two that can drift.
   */
  seedJournalFromInitialEvents = async (
    matchId: string,
    events: readonly IGameEvent[],
  ): Promise<void> => {
    if (events.length === 0) return;
    const meta = this.getMatchRow(matchId);
    if (!meta) return;
    const batch: IMatchCommandBatch = {
      commandId: `create:${matchId}`,
      actorId: (JSON.parse(meta.meta_json) as IMatchMeta).hostPlayerId,
      expectedRevision: nextMatchSequenceAfter(null),
      events,
      expectedPostStateDigest: digestCommandPostState(
        foldMatchSession(matchId, events),
      ),
    };
    const stored = await this.getEvents(matchId, 0);
    const exactOpening =
      stored.length >= events.length &&
      events.every(
        (event, index) =>
          canonicalizeJsonV1(
            withoutUndefinedProperties(
              prepareEventForSerialization(event, 'match-broadcast'),
            ),
          ) === canonicalizeJsonV1(withoutUndefinedProperties(stored[index])),
      );
    if (!exactOpening || firstNonContiguousSequence(batch) !== null) {
      throw new Error('journal-seed:opening-history-mismatch');
    }

    const committedAt = new Date().toISOString();
    this.db.transaction(() => {
      const receipt = readCommandReceipt(this.db, matchId, batch.commandId);
      if (receipt) {
        if (
          !matchesCommandFingerprint(receipt.fingerprint, batch) ||
          receipt.expectedPostStateDigest !== batch.expectedPostStateDigest
        ) {
          throw new Error('journal-seed:command-identity-conflict');
        }
        return;
      }
      this.insertServerReceipt(matchId, batch, committedAt);
    })();

    // The receipt commits first. If the second database is unavailable,
    // restart recovery now has the trusted identity needed to finish.
    await this.mirrorCommittedBatch(matchId, batch, true);
  };

  /** The receipt of events the server itself wrote, not a player's order. */
  private insertServerReceipt(
    matchId: string,
    batch: IMatchCommandBatch,
    committedAt: string,
  ): void {
    this.db
      .prepare(
        `INSERT INTO mp_command_receipts
           (match_id, command_id, actor_id, first_revision, last_revision,
            event_count, fingerprint, post_digest, committed_at,
            served_branch_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        matchId,
        batch.commandId,
        batch.actorId,
        itemAt(batch.events, 0).sequence,
        itemAt(batch.events, batch.events.length - 1).sequence,
        batch.events.length,
        matchCommandFingerprint(batch),
        batch.expectedPostStateDigest,
        committedAt,
        batch.servedBranchId ?? null,
      );
  }

  /**
   * One receipt for the newest `added` entries, which came from another
   * device without any. The journal catches up from receipts at the next
   * start. A match whose earlier entries have none gets none here either.
   */
  private receiptForReceivedEntries(matchId: string, added: number): void {
    const last = readLastCommandReceipt(this.db, matchId);
    const events = this.storedEvents(matchId, 0);
    const first = events.length - added;
    if (last?.lastRevision !== first - 1) return;
    this.insertServerReceipt(
      matchId,
      {
        commandId: `match-record:${matchId}:${first}`,
        actorId: last.actorId,
        ...(last.servedBranchId === undefined
          ? {}
          : { servedBranchId: last.servedBranchId }),
        expectedRevision: first,
        events: events.slice(first),
        expectedPostStateDigest: digestCommandPostState(
          foldMatchSession(matchId, events),
        ),
      },
      new Date().toISOString(),
    );
  }

  recoverJournalBatches = async (
    matchId: string,
    servedBranchId?: string | null,
  ): Promise<JournalBatchRecovery> => {
    if (getCombatJournalAuthorityMode() !== 'enabled') {
      return { kind: 'unchanged' };
    }
    if (!this.isCapabilityDbAvailable()) {
      // A legacy boot may have no journal. An explicit retry must never
      // tell a player the journal was verified when we could not read it.
      return servedBranchId === undefined
        ? { kind: 'unchanged' }
        : {
            kind: 'blocked',
            reason: 'partial-history',
            evidence: ['capability-db-unavailable'],
            retryable: true,
          };
    }
    const events = await this.getEvents(matchId, 0);
    if (events.length === 0) return { kind: 'unchanged' };
    const db = this.capabilityDatabase();
    const head = readEffectiveStreamHead(
      db,
      new SQLiteEventHistoryBranchStore(db),
      matchStreamRef(matchId),
    );
    const sameBranch = isLivePathBranchId(head.branchId)
      ? servedBranchId == null
      : servedBranchId === head.branchId;
    if (!sameBranch || head.revision > events.length) {
      return {
        kind: 'blocked',
        reason: 'partial-history',
        evidence: [
          `journal head '${head.branchId}' at revision ${head.revision} cannot be extended to ${events.length}`,
        ],
      };
    }
    // The log can have the right length but hold an abandoned branch.
    // Verify all inherited segments before acknowledging or repairing it.
    if (servedBranchId !== undefined && head.revision > 0) {
      const prefix = await readActivatedBranchGameEvents(
        matchId,
        head.branchId,
        head.revision,
        db,
      );
      if (!sameStoredEvents(prefix, events.slice(0, head.revision))) {
        return {
          kind: 'blocked',
          reason: 'partial-history',
          evidence: ['journal and stored events disagree'],
        };
      }
    }
    // A complete journal needs no historical match-store receipts. This
    // preserves pre-U43 streams whose opening batch predates create receipts.
    if (head.revision === events.length) return { kind: 'unchanged' };

    // A battle begun before battles were recorded here has no journal and was
    // never admitted to it. If its receipts cannot rebuild one (none for the
    // opening, or a state this version computes otherwise), it is played to
    // the end from the match log, without a rewind.
    const neverJournaled =
      head.revision === 0 &&
      servedBranchId == null &&
      this.getJournalAuthorityBaseline(matchId) === null;
    const cannotCatchUp = (evidence: string): JournalBatchRecovery => {
      if (!neverJournaled)
        return {
          kind: 'blocked',
          reason: 'partial-history',
          evidence: [evidence],
        };
      logger.info(
        `[DurableMatchStore] match ${matchId} stays without a journal: ${evidence}`,
      );
      return { kind: 'unchanged' };
    };

    const receipts = readCommandReceipts(this.db, matchId, head.revision);
    const journal = new SQLiteEventJournalWriter(db);
    const batches: IMatchCommandBatch[] = [];
    let nextRevision = head.revision;
    let reconstructed =
      head.revision === 0
        ? undefined
        : foldMatchSession(matchId, events.slice(0, head.revision));
    for (const receipt of receipts) {
      const batchEvents = events.slice(
        receipt.firstRevision,
        receipt.lastRevision + 1,
      );
      const batch: IMatchCommandBatch = {
        commandId: receipt.commandId,
        actorId: receipt.actorId,
        ...commandRequestFields(receipt),
        expectedRevision: receipt.firstRevision,
        events: batchEvents,
        expectedPostStateDigest: receipt.expectedPostStateDigest,
        journalAuthorityCommand: true,
      };
      const valid =
        receipt.servedBranchId === (servedBranchId ?? undefined) &&
        !journal.hasCommandId(receipt.commandId) &&
        receipt.commandId.trim().length > 0 &&
        receipt.actorId.trim().length > 0 &&
        matchesCommandFingerprint(receipt.fingerprint, batch) &&
        receipt.firstRevision === nextRevision &&
        receipt.eventCount === batchEvents.length &&
        receipt.lastRevision ===
          receipt.firstRevision + receipt.eventCount - 1 &&
        receipt.expectedPostStateDigest != null &&
        receipt.expectedPostStateDigest.length > 0;
      if (!valid) {
        return cannotCatchUp(
          `stored receipt '${receipt.commandId || '<empty>'}' does not identify revisions ${nextRevision}..${receipt.lastRevision}`,
        );
      }
      const postState = foldMatchSession(matchId, batchEvents, reconstructed);
      const postDigest = digestCommandPostState(postState);
      if (!verifyAppliedDigest(postDigest, receipt.expectedPostStateDigest)) {
        return cannotCatchUp(
          `stored receipt '${receipt.commandId}' has a corrupt post-state digest`,
        );
      }
      reconstructed = postState;
      batches.push(batch);
      nextRevision = receipt.lastRevision + 1;
    }
    if (nextRevision !== events.length) {
      return cannotCatchUp(
        `stored receipts cover missing revisions ${head.revision}..${nextRevision - 1}; match log holds ${events.length} events`,
      );
    }

    if (batches[0]?.expectedRevision !== head.revision) {
      return cannotCatchUp(
        `journal head revision ${head.revision} splits a stored command batch`,
      );
    }
    try {
      for (const batch of batches) {
        await this.mirrorCommittedBatch(matchId, batch, true);
      }
    } catch (error) {
      return {
        kind: 'blocked',
        reason: 'partial-history',
        evidence: [
          error instanceof Error ? error.message : 'journal recovery failed',
        ],
        ...(error instanceof CommittedMatchMirrorError && error.retryable
          ? { retryable: true as const }
          : {}),
      };
    }
    return { kind: 'recovered' };
  };

  getCommandReceipt = async (
    matchId: string,
    commandId: string,
  ): Promise<IMatchCommandReceipt | null> => {
    return readCommandReceipt(this.db, matchId, commandId);
  };

  getLastCommandReceipt = async (
    matchId: string,
  ): Promise<IMatchCommandReceipt | null> => {
    return readLastCommandReceipt(this.db, matchId);
  };

  hasSupersededCommand = async (
    matchId: string,
    commandId: string,
  ): Promise<boolean> => {
    if (!this.getMatchRow(matchId)) throw new MatchNotFoundError(matchId);
    return readSupersededCommand(this.db, matchId, commandId) !== undefined;
  };

  journalCommandIdTaken = (matchId: string, commandId: string): boolean => {
    if (getCombatJournalAuthorityMode() !== 'enabled') return false;
    return (
      anotherMatchHoldsCommand(this.db, matchId, commandId) ||
      (this.isCapabilityDbAvailable() &&
        new SQLiteEventJournalWriter(this.capabilityDatabase()).hasCommandId(
          commandId,
        ))
    );
  };

  /**
   * Move the live tail from `fromSequence` inclusive into sibling
   * tables. Called from the rewind rebuild / boot fold after
   * activation — never from commit.
   */
  supersedeFrom = async (
    matchId: string,
    fromSequence: number,
    at: string,
  ): Promise<void> => {
    if (!this.getMatchRow(matchId)) throw new MatchNotFoundError(matchId);
    supersedeMatchStoreFrom(this.db, matchId, fromSequence, at);
  };

  getJournalAuthorityStarted = async (
    matchId: string,
  ): Promise<IMatchJournalAuthorityStarted | null> => {
    const row = this.db
      .prepare(`SELECT * FROM mp_journal_authority_started WHERE match_id = ?`)
      .get(matchId) as IJournalAuthorityStartedRow | undefined;
    return row ? startedFrom(row) : null;
  };

  appendEvent = async (matchId: string, event: IGameEvent): Promise<void> => {
    const match = this.getMatchRow(matchId);
    if (!match) throw new MatchNotFoundError(matchId);
    // Transactional all-or-nothing: the sequence-collision check, the
    // event INSERT, and the `updated_at` bump all run inside a single
    // SQLite transaction.
    //
    // The collision is detected by an EXPLICIT check inside the
    // transaction (a SELECT for the existing live `(matchId, sequence)`
    // row) rather than by catching the unique-index violation — the
    // explicit check is deterministic and independent of how a given
    // better-sqlite3 build phrases / surfaces its `SqliteError`. The
    // live PK remains as a defense-in-depth backstop against a
    // concurrent writer that races between the check and the INSERT.
    // A superseded row at this sequence is not a collision: it was
    // moved into the sibling table by supersedeFrom.
    const tx = this.db.transaction((mId: string, evt: IGameEvent) => {
      const existing = this.db
        .prepare(
          `SELECT 1 FROM mp_match_events
           WHERE match_id = ? AND sequence = ?`,
        )
        .get(mId, evt.sequence);
      if (existing) {
        throw new MatchStoreSequenceCollisionError(mId, evt.sequence);
      }
      try {
        this.db
          .prepare(
            `INSERT INTO mp_match_events (match_id, sequence, event_json)
             VALUES (?, ?, ?)`,
          )
          .run(mId, evt.sequence, serializeEvent(evt, 'match-broadcast'));
      } catch (e) {
        // Backstop: a concurrent writer won the race between the
        // SELECT above and this INSERT — the unique constraint catches
        // it. Map it to the same collision error.
        if (isUniqueConstraintError(e)) {
          throw new MatchStoreSequenceCollisionError(mId, evt.sequence);
        }
        throw e;
      }
      this.touchMatch(mId, match.meta_json);
      this.record.seal(mId);
    });
    tx(matchId, event);
  };

  /**
   * Keeps `updatedAt` fresh both on the row column and inside the
   * serialized meta blob, so a later `getMatchMeta` agrees with the
   * column-level filter used by recovery.
   */
  private touchMatch(matchId: string, metaJson: string): void {
    const nextMeta: IMatchMeta = {
      ...(JSON.parse(metaJson) as IMatchMeta),
      updatedAt: new Date().toISOString(),
    };
    this.db
      .prepare(
        `UPDATE mp_matches SET updated_at = ?, meta_json = ?
           WHERE match_id = ?`,
      )
      .run(nextMeta.updatedAt, JSON.stringify(nextMeta), matchId);
  }

  /**
   * See `IPublicationOutboxStore.listPendingPublications`. An unknown
   * match answers `[]` rather than throwing, unlike every other reader
   * here.
   */
  listPendingPublications = async (
    matchId: string,
  ): Promise<readonly IMatchPublication[]> => {
    const rows = this.db
      .prepare(
        `SELECT sequence, command_id, event_json, created_at
         FROM mp_match_outbox
         WHERE match_id = ? AND published_at IS NULL
         ORDER BY sequence ASC`,
      )
      .all(matchId) as IOutboxRow[];
    return rows.map((row) => ({
      matchId,
      sequence: row.sequence,
      commandId: row.command_id,
      event: JSON.parse(row.event_json) as IGameEvent,
      createdAt: row.created_at,
    }));
  };

  /**
   * See `IPublicationOutboxStore.markPublicationsPublished`. ONLY the
   * named sequences are marked; a row nobody named stays pending, which
   * stops a drain that died halfway from forgetting the frames it never
   * sent.
   *
   * There is deliberately no `published_at IS NULL` guard. It would read
   * as "the first mark stays authoritative", but `published_at` is on no
   * record this store hands out and in no SELECT it answers with, so no
   * caller could tell whether the guard was there — and a rule whose
   * removal no test can notice is not a rule.
   */
  markPublicationsPublished = async (
    matchId: string,
    sequences: readonly number[],
  ): Promise<void> => {
    if (sequences.length === 0) return;
    const publishedAt = new Date().toISOString();
    const mark = this.db.prepare(
      `UPDATE mp_match_outbox SET published_at = ?
       WHERE match_id = ? AND sequence = ?`,
    );
    this.db.transaction(() => {
      for (const sequence of sequences) {
        mark.run(publishedAt, matchId, sequence);
      }
    })();
  };

  getCombatOutcomeOutbox = async (
    matchId: string,
  ): Promise<IMatchCombatOutcomeOutbox | null> => {
    const row = this.db
      .prepare(
        `SELECT outcome_id, outcome_version, outcome_json, created_at, published_at
         FROM mp_combat_outcome_outbox WHERE match_id = ?`,
      )
      .get(matchId) as ICombatOutcomeOutboxRow | undefined;
    if (!row) return null;
    return {
      matchId,
      outcomeId: row.outcome_id,
      outcomeVersion: row.outcome_version,
      outcome: JSON.parse(row.outcome_json) as ICombatOutcome,
      createdAt: row.created_at,
      publishedAt: row.published_at,
    };
  };

  listPendingOutcomeMatchIds = async (): Promise<readonly string[]> => {
    const rows = this.db
      .prepare(
        `SELECT o.match_id
       FROM mp_matches m JOIN mp_combat_outcome_outbox o ON o.match_id = m.match_id
       WHERE m.status = 'completed' AND o.published_at IS NULL`,
      )
      .all() as { readonly match_id: string }[];
    return rows.map((row) => row.match_id);
  };

  markCombatOutcomePublished = async (
    matchId: string,
    outcomeId: string,
  ): Promise<void> => {
    this.db
      .prepare(
        `UPDATE mp_combat_outcome_outbox SET published_at = ?
         WHERE match_id = ? AND outcome_id = ? AND published_at IS NULL`,
      )
      .run(new Date().toISOString(), matchId, outcomeId);
  };

  appendViewerDeliveryRecord = async (
    record: IViewerDeliveryRecord,
  ): Promise<void> => {
    insertViewerDeliveryRecord(this.db, record);
  };

  listViewerDeliveryRecords = async (
    matchId: string,
  ): Promise<readonly IViewerDeliveryRecord[]> => {
    return selectViewerDeliveryRecords(this.db, matchId);
  };

  /** See `IViewerDeliveryAcknowledgementStore`. Monotonic in the SQL. */
  acknowledgeViewerDelivery = async (
    ack: IViewerDeliveryAcknowledgement,
  ): Promise<void> => {
    upsertViewerDeliveryAcknowledgement(this.db, ack);
  };

  getViewerDeliveryAcknowledgement = async (
    matchId: string,
    playerId: string,
  ): Promise<IViewerDeliveryAcknowledgement | null> => {
    return selectViewerDeliveryAcknowledgement(this.db, matchId, playerId);
  };

  getEvents = async (
    matchId: string,
    fromSeq = 0,
  ): Promise<readonly IGameEvent[]> => {
    if (!this.getMatchRow(matchId)) {
      throw new MatchNotFoundError(matchId);
    }
    return this.storedEvents(matchId, fromSeq);
  };

  private storedEvents(matchId: string, fromSeq: number): IGameEvent[] {
    const rows = this.db
      .prepare(
        `SELECT event_json FROM mp_match_events
         WHERE match_id = ? AND sequence >= ?
         ORDER BY sequence ASC`,
      )
      .all(matchId, fromSeq <= 0 ? 0 : fromSeq) as IEventRow[];
    return rows.map((r) => JSON.parse(r.event_json) as IGameEvent);
  }

  checkMatchRecord = (matchId: string): MatchRecordCheck =>
    this.record.check(matchId);

  /** Damage to the record, or null; for a list, where most were checked before. */
  recheckMatchRecord = (
    matchId: string,
  ): Extract<MatchRecordCheck, { kind: 'broken' }> | null =>
    this.record.recheck(matchId);

  /** This device's record from entry `from` on, for another device. */
  copyMatchRecord = (matchId: string, from = 0): MatchRecordCopy =>
    this.exchange.copy(matchId, from);

  /**
   * Catches up from another device's entries, all or none of them. Only for a
   * match no host here is running.
   */
  receiveMatchRecord = (
    matchId: string,
    stretch: IMatchRecordStretch,
  ): MatchRecordCatchUp =>
    // Immediate: nobody else may add an entry between the check and the write.
    this.db
      .transaction(() => {
        const result = this.exchange.receive(matchId, stretch);
        const match = this.getMatchRow(matchId);
        if (match && result.kind === 'accepted' && result.added > 0) {
          this.touchMatch(matchId, match.meta_json);
          this.receiptForReceivedEntries(matchId, result.added);
        }
        return result;
      })
      .immediate();

  /** Begins to keep, or catches up, the record of a match another device leads. */
  adoptMatchRecord = (input: IAdoptedMatchRecord): MatchRecordCatchUp =>
    this.db
      .transaction(() => this.exchange.adopt(input, this.receiveMatchRecord))
      .immediate();

  intactMatchPart = (matchId: string): IIntactMatchPart | null =>
    this.record.intactPart(matchId);

  /** One page of `copyMatchRecord`, as the home door answers it. */
  matchRecordPage = (matchId: string, from: number): DoorRecordAnswer =>
    this.exchange.page(matchId, from);

  /** The public key this computer signs its records with. */
  recordKey = (): string => this.record.publicKey();

  /** Deletes a kept copy; never a match that is led here. */
  forgetKeptRecord = (matchId: string): void => this.exchange.forget(matchId);

  /** Where a kept record was taken from; null for a match led here. */
  keptFrom = (matchId: string): string | null => this.record.keptFrom(matchId);

  readMatchRecordState = (matchId: string): IMatchRecordState | null =>
    this.record.lastState(matchId);

  getMatchMeta = async (matchId: string): Promise<IMatchMeta> => {
    const row = this.getMatchRow(matchId);
    if (!row) throw new MatchNotFoundError(matchId);
    return JSON.parse(row.meta_json) as IMatchMeta;
  };

  updateMatchMeta = async (
    matchId: string,
    patch: IMatchMetaPatch,
  ): Promise<void> => {
    const row = this.getMatchRow(matchId);
    if (!row) throw new MatchNotFoundError(matchId);
    const before = JSON.parse(row.meta_json) as IMatchMeta;
    this.writeMetaRow(matchId, patchMatchMeta(before, patch));
  };

  /**
   * Compare-and-swap (M-H2). Read, revision check and write share one
   * synchronous span, so a competing writer in this process cannot slip in;
   * `AND meta_json = ?` makes the UPDATE itself the guard, so a writer on
   * another connection that changed the row since it was read is a conflict
   * too, never an overwrite.
   */
  updateMatchMetaIf = async (
    matchId: string,
    guard: { readonly expectedRevision: number },
    patch: IMatchMetaPatch,
  ): Promise<MatchMetaUpdateResult> => {
    const row = this.getMatchRow(matchId);
    if (!row) throw new MatchNotFoundError(matchId);
    const before = JSON.parse(row.meta_json) as IMatchMeta;
    if (metaRevision(before) !== guard.expectedRevision) {
      return { kind: 'conflict', meta: before };
    }
    const nextMeta = patchMatchMeta(before, patch);
    if (this.writeMetaRow(matchId, nextMeta, row.meta_json) !== 1) {
      return { kind: 'conflict', meta: await this.getMatchMeta(matchId) };
    }
    return { kind: 'applied', meta: nextMeta };
  };

  /** Row writer for metadata; `unchangedFrom` adds the compare-and-swap guard. */
  private writeMetaRow(
    matchId: string,
    nextMeta: IMatchMeta,
    unchangedFrom?: string,
  ): number {
    // Invite codes resolve ONLY while the match is in `lobby` status.
    const indexedRoomCode = nextMeta.roomCode ?? null;
    try {
      return this.db.transaction(() => {
        const { changes } = this.db
          .prepare(
            `UPDATE mp_matches
         SET status = ?, room_code = ?, updated_at = ?, meta_json = ?
         WHERE match_id = ?${unchangedFrom === undefined ? '' : ' AND meta_json = ?'}`,
          )
          .run(
            nextMeta.status,
            indexedRoomCode,
            nextMeta.updatedAt,
            JSON.stringify(nextMeta),
            matchId,
            ...(unchangedFrom === undefined ? [] : [unchangedFrom]),
          );
        // Leaving the lobby settles who plays, which starts the record.
        if (changes === 1) this.record.seal(matchId);
        return changes;
      })();
    } catch (error) {
      throwRoomCodeWriteError(error, indexedRoomCode);
    }
  }

  getMatchByRoomCode = async (roomCode: string): Promise<IMatchMeta | null> => {
    const normalized = normalizeRoomCode(roomCode);
    const row = this.db
      .prepare('SELECT * FROM mp_matches WHERE room_code = ?')
      .get(normalized) as IMatchRow | undefined;
    if (!row) return null;
    if (row.status !== 'lobby') return null;
    return JSON.parse(row.meta_json) as IMatchMeta;
  };

  closeMatch = async (matchId: string): Promise<void> => {
    const row = this.getMatchRow(matchId);
    if (!row) return; // idempotent — closing a missing match is a no-op
    if (row.status === 'completed') return; // already closed
    const nextMeta = patchMatchMeta(JSON.parse(row.meta_json) as IMatchMeta, {
      status: 'completed',
    });
    this.writeMetaRow(matchId, nextMeta);
  };

  // ---------------------------------------------------------------------------
  // Recovery + retention surface (not part of the IMatchStore contract)
  // ---------------------------------------------------------------------------

  /**
   * Enumerate the metadata of every match in `status: 'active'`. Used
   * by the server-startup recovery routine (design D3) to re-instantiate
   * a `ServerMatchHost` per surviving match. Synchronous-class read
   * exposed async to match the rest of the store's surface.
   */
  listActiveMatches = async (): Promise<readonly IMatchMeta[]> => {
    const rows = this.db
      .prepare("SELECT meta_json FROM mp_matches WHERE status = 'active'")
      .all() as Pick<IMatchRow, 'meta_json'>[];
    return rows.map((r) => JSON.parse(r.meta_json) as IMatchMeta);
  };

  /**
   * Enumerate every tracked match, optionally filtered by `status`.
   * `add-matchmaking-and-spectator` (M3, design D2): the joinable-lobby
   * and spectatable-match queries both read through this method. The
   * `status` filter hits the `idx_mp_matches_status` index so a scan is
   * never needed for a single-status query.
   */
  listMatches = async (
    filter: { readonly status?: IMatchMeta['status'] } = {},
  ): Promise<readonly IMatchMeta[]> => {
    const rows = filter.status
      ? (this.db
          .prepare('SELECT meta_json FROM mp_matches WHERE status = ?')
          .all(filter.status) as Pick<IMatchRow, 'meta_json'>[])
      : (this.db.prepare('SELECT meta_json FROM mp_matches').all() as Pick<
          IMatchRow,
          'meta_json'
        >[]);
    return rows.map((r) => JSON.parse(r.meta_json) as IMatchMeta);
  };

  /**
   * Remove the lobbies that never started and whose last change is more than
   * `STALE_LOBBY_AGE_MS` old, with their rows. Returns how many. Kept: every
   * other status; a co-op campaign session or mission; and a lobby holding any
   * event besides the opening, a rewound event or a battle result. The
   * immediate transaction reads status and age under the write lock, so a
   * lobby launched meanwhile stays.
   *
   * A lobby may name an encounter, contract or scenario and is removed all the
   * same: nothing refers back to it, because the hosted encounter link takes
   * only an active co-op mission (`hostedEncounterLinkRoute.ts`).
   */
  removeStaleLobbies = (now: number = Date.now()): number => {
    const cutoff = new Date(now - STALE_LOBBY_AGE_MS).toISOString();
    return this.db
      .transaction(() => {
        const stale = (
          this.db.prepare(STALE_LOBBY_SQL).all(cutoff) as Array<{
            match_id: string;
          }>
        ).map((row) => row.match_id);
        removeMatchRows(this.db, stale);
        return stale.length;
      })
      .immediate();
  };

  /**
   * Remove one closed match with all its rows, in one transaction. False, and
   * nothing changes, when there is no closed match with this id. Who may ask,
   * and which closed matches are kept, is `matchHistory.ts`.
   */
  deleteFinishedMatch = (matchId: string): boolean =>
    this.db
      .transaction(() => {
        if (this.getMatchRow(matchId)?.status !== 'completed') return false;
        removeMatchRows(this.db, [matchId]);
        return true;
      })
      .immediate();

  /** When the stored events say the battle ended, or null. One query. */
  readGameEndedAt = (matchId: string): string | null => {
    const row = this.db
      .prepare(
        `SELECT json_extract(event_json, '$.timestamp') AS endedAt
           FROM mp_match_events
          WHERE match_id = ?
            AND CASE WHEN json_valid(event_json)
              THEN json_extract(event_json, '$.type') END
              = '${GameEventType.GameEnded}'
          ORDER BY sequence DESC LIMIT 1`,
      )
      .get(matchId) as { endedAt: string } | undefined;
    return row?.endedAt ?? null;
  };

  /** Number of matches currently tracked. Test/observability only. */
  size = (): number => {
    const row = this.db
      .prepare('SELECT COUNT(*) AS n FROM mp_matches')
      .get() as { n: number };
    return row.n;
  };

  /**
   * The match-file SQLite handle. Coordinated-correction saga rows live
   * here, not in the campaign journal, so the N+1 gate has to read this
   * connection rather than `getSQLiteService()`.
   */
  getDatabase = (): Database.Database => this.db;

  /** Close the underlying SQLite handle. Call on server shutdown. */
  close = (): void => {
    try {
      this.db.pragma('wal_checkpoint(TRUNCATE)');
    } catch {
      // best-effort checkpoint; close regardless
    }
    this.db.close();
  };

  // ---------------------------------------------------------------------------
  // Internals
  // ---------------------------------------------------------------------------

  private getMatchRow(matchId: string): IMatchRow | undefined {
    return this.db
      .prepare('SELECT * FROM mp_matches WHERE match_id = ?')
      .get(matchId) as IMatchRow | undefined;
  }
}

/**
 * True iff the error is a SQLite UNIQUE/PRIMARY-KEY constraint
 * violation. better-sqlite3 throws a `SqliteError` carrying a `.code`
 * (e.g. `SQLITE_CONSTRAINT_PRIMARYKEY`, `SQLITE_CONSTRAINT_UNIQUE`, or
 * the broader `SQLITE_CONSTRAINT`); the human message is
 * "UNIQUE constraint failed: ...". We match on EITHER so the detection
 * is robust across better-sqlite3 versions and platform builds — a CI
 * runner's prebuilt binary can phrase the message differently from a
 * locally-compiled one.
 */
function isUniqueConstraintError(e: unknown): boolean {
  // Delegates to the shared predicate, which duck-types rather than
  // gating on `instanceof Error` - a cross-realm error object carries a
  // usable message and code but fails the identity check.
  return isSqliteUniqueConstraintError(e);
}

/** Translate only this index; sequence, match-id and other failures retain their meaning. */
function throwRoomCodeWriteError(
  error: unknown,
  roomCode: string | null,
): never {
  if (
    roomCode &&
    isSqliteUniqueConstraintError(error) &&
    /UNIQUE constraint failed: mp_matches\.room_code$/.test(
      sqliteConstraintMessage(error),
    )
  ) {
    throw new RoomCodeCollisionError(roomCode);
  }
  throw error;
}
