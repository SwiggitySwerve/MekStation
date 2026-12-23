/**
 * Read-only proof, for the Phase 5 cutover coordinator, that each active
 * hosted match on a copy can continue. It builds on
 * `inspectSqliteHistories` (integrity, fold, provenance, live-path
 * branches) and then runs, against the copied handles only, the owners
 * restart recovery runs: `recoverStoredMatchSession` with the match's
 * co-op mission, the campaign copy's assigned units and dice that refuse
 * to roll, then the rollback-reader selection over the authority
 * baseline, branch head and command receipt. A started marker is held to
 * the receipt it was committed beside. A rewound match continues from the
 * effective path the inspection proved (`proveHostedRewind`), folded as
 * restart recovery folds it, and no live receipt may lie past its head.
 *
 * Nothing global is opened: the custom-unit library, HTTP and every SQLite
 * read other than the two handles are out of reach, so a unit that would
 * need them is refused rather than read from the live process.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/game-session-management/spec.md
 */
import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IGameEvent, IGameSession } from '@/types/gameplay';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { AssignedCatalogRecoveryError } from '@/lib/multiplayer/server/coopMissionAssignedDesign';
import { isLivePathBranchId } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { foldMatchSession } from '@/lib/multiplayer/server/MatchSessionProjector';
import {
  deriveServerAdaptedUnits,
  type IStoredMatchRecoveryReaders,
  MatchUnitReferenceError,
  recoverStoredMatchSession,
} from '@/lib/multiplayer/server/matchUnitBootstrap';
import { selectRecoveredMatchRollbackReader } from '@/lib/multiplayer/server/ServerMatchHost';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';

import { integer, SqliteLinkReader, text } from '../links/sqliteLinkReader';
import { SqliteLinkStore } from '../links/sqliteLinkTypes';
import { digestOf } from './historyCollector';
import {
  readCommandReceipts,
  rollbackReaderStore,
} from './hostedContinuationStore';
import {
  HOSTED_CONTINUATION_REPORT_FORMAT,
  HostedContinuationRefusal,
  type IHostedContinuationCheck,
  type IHostedContinuationHandles,
  type IHostedContinuationReport,
  type IHostedHistoryProof,
} from './hostedContinuationTypes';
import { eventsByMatch, readLiveLog } from './hostedHistories';
import { inspectSqliteHistories } from './inspectSqliteHistories';
import {
  type ISqliteHistory,
  type ISqliteHistoryReport,
  SqliteHistoryIssueCode,
  SqliteHistoryKind,
  SqliteHistoryProvenance,
  SqliteHistoryState,
} from './sqliteHistoryTypes';

class Refused extends Error {
  constructor(readonly reason: string) {
    super(reason);
  }
}

/**
 * The recovery owner's readers over the copy: the live custom library is a
 * global store and is never read, and each listed built-in's assigned copy
 * is read from the campaign handle.
 */
type CopyReaders = Required<
  Pick<IStoredMatchRecoveryReaders, 'readCustom' | 'readAssigned'>
>;

function copyReaders(campaign: SqliteLinkReader): CopyReaders {
  return {
    readCustom: () => null,
    readAssigned: (campaignId, unit) =>
      readAssignedDesign(campaignId, unit, campaign.ownerReadHandle()),
  };
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * An effective head off the live path. The inspection either proved its
 * rewind or flagged it `rewound-branch-unverified`.
 */
const isRewound = (history: ISqliteHistory) =>
  history.effectiveBranchId !== null &&
  !isLivePathBranchId(history.effectiveBranchId);

/** The inspection's verdict on this history, as a continuation refusal. */
function historyRefusal(
  inspection: ISqliteHistoryReport,
  matchId: string,
): HostedContinuationRefusal | ISqliteHistory {
  const id = `${SqliteHistoryKind.HostedMatch}:match/${matchId}`;
  const history = inspection.histories.find((entry) => entry.id === id);
  if (!history || inspection.blocked.some((entry) => entry.historyId === id))
    return HostedContinuationRefusal.HistoryBlocked;
  if (
    (history.supersededEventCount > 0 && !isRewound(history)) ||
    inspection.issues.some(
      (issue) =>
        issue.historyId === id &&
        issue.code === SqliteHistoryIssueCode.RewoundBranchUnverified,
    )
  )
    return HostedContinuationRefusal.RewindUnresolved;
  if (history.provenance !== SqliteHistoryProvenance.Recorded)
    return HostedContinuationRefusal.ProvenanceMissing;
  if (history.state !== SqliteHistoryState.Suspended)
    return HostedContinuationRefusal.NotSuspended;
  return history;
}

/**
 * A rewind moves every receipt at or past its cut aside
 * (`supersedeMatchStoreFrom`), so a live receipt past the head belongs to
 * a cut line.
 */
function assertReceiptsWithinHead(
  matches: SqliteLinkReader,
  matchId: string,
  events: readonly IGameEvent[],
): void {
  const head = events[events.length - 1]?.sequence ?? -1;
  if (
    readCommandReceipts(matches, matchId).some(
      (receipt) => receipt.lastRevision > head,
    )
  )
    throw new Refused(HostedContinuationRefusal.RewindUnresolved);
}

/**
 * Every unit recovers as the owner recovers it: from the catalog, its
 * recorded snapshot, or (listed in the co-op mission) its assigned copy.
 * A missing, changed or unadaptable copy refuses; it never reads the
 * catalog. Recovery skips a catalog miss, so coverage is checked here.
 */
async function assertUnitsResolve(
  session: IGameSession,
  meta: IMatchMeta,
  readers: CopyReaders,
): Promise<void> {
  let adapted;
  try {
    adapted = await deriveServerAdaptedUnits(
      session,
      readers.readCustom,
      meta.coopMission,
      readers.readAssigned,
    );
  } catch (error) {
    throw new Refused(
      error instanceof AssignedCatalogRecoveryError ||
        error instanceof MatchUnitReferenceError
        ? HostedContinuationRefusal.AssignedConstructionRefused
        : HostedContinuationRefusal.RecoveryRefused,
    );
  }
  const covered = new Set(adapted.map((unit) => unit.id));
  if (session.units.some((unit) => !covered.has(unit.id)))
    throw new Refused(HostedContinuationRefusal.UnitUnresolved);
}

/** Recovery adopts the fold; a die drawn here would not be private. */
async function recoverWithoutRolling(
  session: IGameSession,
  meta: IMatchMeta,
  readers: CopyReaders,
) {
  let rolled = false;
  const refuseRoll: D6Roller = () => {
    rolled = true;
    throw new Error('Verification never rolls');
  };
  try {
    const recovered = await recoverStoredMatchSession(session, meta, {
      ...readers,
      d6Roller: refuseRoll,
    });
    if (rolled) throw new Error('rolled');
    return recovered;
  } catch {
    throw new Refused(
      rolled
        ? HostedContinuationRefusal.RecoveryRolled
        : HostedContinuationRefusal.RecoveryRefused,
    );
  }
}

/**
 * A started marker is committed in the same transaction as its command's
 * receipt (`DurableMatchStore.appendCommandBatch`), so each must name this
 * stream and a receipt with its revisions that the live log reaches.
 */
function assertMarkersMatch(
  matches: SqliteLinkReader,
  matchId: string,
  events: readonly IGameEvent[],
): void {
  const head = events[events.length - 1]?.sequence ?? -1;
  const receipts = readCommandReceipts(matches, matchId);
  for (const { cells } of matches.table('mp_journal_authority_started').rows) {
    if (text(cells.match_id) !== matchId) continue;
    const first = integer(cells.first_revision);
    const last = integer(cells.last_revision);
    const receipt = receipts.find(
      (row) => row.commandId === text(cells.command_id),
    );
    if (
      text(cells.stream_type) !== 'match' ||
      text(cells.stream_id) !== matchId ||
      !receipt ||
      receipt.firstRevision !== first ||
      receipt.lastRevision !== last ||
      last === null ||
      last > head
    )
      throw new Refused(HostedContinuationRefusal.JournalMarkerMismatch);
  }
}

async function verifyActiveMatch(
  inspection: ISqliteHistoryReport,
  matches: SqliteLinkReader,
  campaign: SqliteLinkReader | null,
  liveRows: ReturnType<typeof eventsByMatch>,
  matchId: string,
  metaJson: string | null,
): Promise<void> {
  if (!campaign)
    throw new Refused(HostedContinuationRefusal.CampaignStoreMissing);
  const history = historyRefusal(inspection, matchId);
  if (typeof history === 'string') throw new Refused(history);

  // Reviewable means the inspection already read both without refusal.
  const events = readLiveLog(matchId, liveRows.get(matchId) ?? []);
  const meta = JSON.parse(metaJson ?? '') as IMatchMeta;
  // A proved rewind's live log is its effective path; recovery folds it.
  const rewound = isRewound(history);
  if (rewound) assertReceiptsWithinHead(matches, matchId, events);
  const session = rewound
    ? foldMatchSession(matchId, events)
    : hydrateGameSessionFromEvents(matchId, events);

  const readers = copyReaders(campaign);
  await assertUnitsResolve(session, meta, readers);
  const recovered = await recoverWithoutRolling(session, meta, readers);

  const reader = await selectRecoveredMatchRollbackReader(
    matchId,
    rollbackReaderStore(matches, campaign),
    recovered,
  );
  if (reader.kind === 'blocked')
    throw new Refused(
      `${HostedContinuationRefusal.JournalAuthority}:${reader.reason}`,
    );
  assertMarkersMatch(matches, matchId, events);
}

/**
 * The history inspection and the continuation proof from one inspection of
 * the copies. Each half equals the separate call's report.
 */
export async function inspectAndVerifyHostedContinuations(
  handles: IHostedContinuationHandles,
): Promise<IHostedHistoryProof> {
  if (!handles.matches) throw new Error('Supply the match handle');
  // Validates the handles and proves every history first.
  const inspection = await inspectSqliteHistories(handles);
  const matches = new SqliteLinkReader(
    SqliteLinkStore.Matches,
    handles.matches,
  );
  const campaign = handles.campaign
    ? new SqliteLinkReader(SqliteLinkStore.Campaign, handles.campaign)
    : null;
  const liveRows = eventsByMatch(matches, 'mp_match_events');

  const checks: IHostedContinuationCheck[] = [];
  for (const row of matches.table('mp_matches').rows) {
    if (text(row.cells.status) !== 'active') continue;
    const matchId = text(row.cells.match_id) ?? '';
    try {
      await verifyActiveMatch(
        inspection,
        matches,
        campaign,
        liveRows,
        matchId,
        text(row.cells.meta_json),
      );
      checks.push({ matchId, verified: true });
    } catch (error) {
      if (!(error instanceof Refused)) throw error;
      checks.push({ matchId, verified: false, reason: error.reason });
    }
  }
  checks.sort((a, b) => compare(a.matchId, b.matchId));

  const clean = checks.every((check) => check.verified);
  return {
    inspection,
    continuations: {
      clean,
      checks,
      proofHash: digestOf({
        format: HOSTED_CONTINUATION_REPORT_FORMAT,
        inspection: inspection.reportHash,
        checks,
        clean,
      }),
    },
  };
}

export async function verifyHostedContinuations(
  handles: IHostedContinuationHandles,
): Promise<IHostedContinuationReport> {
  return (await inspectAndVerifyHostedContinuations(handles)).continuations;
}
