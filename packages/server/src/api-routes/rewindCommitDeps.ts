/**
 * Deps the rewind-commit ROUTE hands the history module.
 *
 * Extracted so the handler stays an HTTP adapter: method, body, brand,
 * status. The module must not open a database or read the clock; the
 * route is the one place allowed to supply `nowIso`.
 *
 * Verification is identity-over-`GameEventType` on purpose. The journal
 * reader carries the WHOLE stored `IGameEvent` (the mirror envelope's
 * `matchEvent`) as payload. The baseline pack parses the inner payload
 * shape and would refuse every live match. The census projector still
 * decides every discriminant, so an unknown type fails closed rather
 * than projecting a partial state.
 *
 * The history read is the JOURNAL's: the candidate is cut at the
 * journal's event for the target revision, so the path that verifies it
 * must come from the same journal - the match store's parallel line
 * carries other ids and digests and can never match that anchor.
 */

import type { IViewerProjectionProbe } from '@/lib/events/journal/EventHistoryImpactDerivation';
import type { IGmCombatRewindCommitDeps } from '@/lib/multiplayer/server/history/GmCombatRewindCommit';
import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchJournalEnvelope } from '@/lib/multiplayer/server/MatchStreamJournalMirror';

import { SQLiteEventHistoryArtifactManifestStore } from '@/lib/events/journal/EventHistoryArtifactManifest';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventHistoryCorrectionLeaseStore } from '@/lib/events/journal/SQLiteEventHistoryCorrectionLeaseStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { ReplaySchemaRegistry } from '@/lib/events/replay/ReplaySchemaRegistry';
import {
  REPLAY_LIBRARY_CENSUS_PROJECTOR,
  type IReplayLibraryCensusState,
} from '@/lib/events/replay/ReplaySurfaceGate';
import { rewindMatchReaders } from '@/lib/multiplayer/server/history/CombatRewindBoundary';
import { matchJournalBranchSegmentReader } from '@/lib/multiplayer/server/history/matchJournalBranchSegmentReader';
import {
  openViewerProbe,
  viewerIdsFor,
} from '@/lib/multiplayer/server/history/rewindViewerProbe';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { GameEventType } from '@/types/gameplay/GameSessionInterfaces';

import { type IPreviewBody, isPreviewBody } from './rewindPreviewRouteSupport';

export const REWIND_COMMIT_REASON = 'authorized combat rewind';

export interface IRewindCommitBody extends IPreviewBody {
  readonly reason?: string;
}

export interface IBuildGmCombatRewindCommitDepsInput {
  readonly store: IMatchStore;
  readonly meta: IMatchMeta;
  readonly priorHeadRevision: number;
  /** From `rewindViewers`; a match with hidden information needs it. */
  readonly probe?: IViewerProjectionProbe;
  /** Supplied by the route so the history module never touches the clock. */
  readonly nowIso: () => string;
}

export function isRewindCommitBody(value: unknown): value is IRewindCommitBody {
  if (!isPreviewBody(value)) return false;
  if (!('reason' in value)) return true;
  const { reason } = value;
  return (
    typeof reason === 'string' &&
    reason.trim().length > 0 &&
    reason.trim().length <= 2000
  );
}

const REWIND_COMMIT_VERIFICATION: IGmCombatRewindCommitDeps<IReplayLibraryCensusState>['verification'] =
  {
    registry: new ReplaySchemaRegistry({
      events: Object.values(GameEventType).map((eventType) => ({
        eventType,
        targetSchemaVersion: 1,
        schemas: [
          {
            schemaVersion: 1,
            schemaId: `rewind-commit.${eventType}.v1`,
            parse: (payload: unknown) => payload,
          },
        ],
        transitions: [],
      })),
    }),
    projector: REPLAY_LIBRARY_CENSUS_PROJECTOR,
  };

/**
 * The deps the commit module runs on: the API SQLite handle's branch,
 * lease and manifest stores, the journal reader over that same handle,
 * the probe for this match's viewers, and the route's clock. Re-read the match status and outcome at admission and activation.
 */
export function buildGmCombatRewindCommitDeps(
  input: IBuildGmCombatRewindCommitDepsInput,
): IGmCombatRewindCommitDeps<IReplayLibraryCensusState> {
  // Without its own probe every viewer would seem to read the whole record.
  if (input.meta.config.fogOfWar === true && !input.probe)
    throw new Error('a match with hidden information needs its viewer probe');
  const db = getSQLiteService().getDatabase();
  const branches = new SQLiteEventHistoryBranchStore(db);
  return {
    db,
    branches,
    leases: new SQLiteEventHistoryCorrectionLeaseStore(db, branches),
    manifests: new SQLiteEventHistoryArtifactManifestStore(db),
    reader: matchJournalBranchSegmentReader(
      new SQLiteEventJournal<IMatchJournalEnvelope>(db, input.nowIso),
    ),
    probe: input.probe ?? openViewerProbe(input.meta),
    ...rewindMatchReaders(input.store),
    priorHeadRevision: input.priorHeadRevision,
    viewerIds: viewerIdsFor(input.meta),
    verification: REWIND_COMMIT_VERIFICATION,
    // Fencing compares the process, not the actor. The actor is audit.
    owner: `rewind-commit:${process.pid}`,
    nowIso: input.nowIso,
  };
}
