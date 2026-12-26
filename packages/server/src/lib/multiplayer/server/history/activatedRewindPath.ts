/**
 * Verified game events on the effective replacement branch. Read-only
 * with the supplied database so restart, retry and offline checks agree.
 */
import type Database from 'better-sqlite3';

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import type { IWentBackTo } from '@/types/multiplayer/Protocol';

import {
  materializeBranchPath,
  resolveBranchPath,
} from '@/lib/events/journal/EventHistoryBranchResolver';
import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { matchJournalBranchSegmentReader } from '@/lib/multiplayer/server/history/matchJournalBranchSegmentReader';
import { isLivePathBranchId } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { isGameEvent } from '@/types/gameplay/GameSessionInterfaces';
import { itemAt } from '@/utils/indexed';

import type { IMatchJournalEnvelope } from '../MatchStreamJournalMirror';

import { matchStreamRef } from './GmCombatRewindPreview';

/** As stored: a JSON round trip, then the journal's canonical form. */
const canonicalEvent = (event: IGameEvent): string =>
  canonicalizeJsonV1(JSON.parse(JSON.stringify(event)) as unknown);

export function sameStoredEvents(
  left: readonly IGameEvent[],
  right: readonly IGameEvent[],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      (event, at) =>
        canonicalEvent(event) === canonicalEvent(itemAt(right, at)),
    )
  );
}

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

/**
 * Where the rewind that opened `branchId` led, or undefined when that is no
 * stored rewind branch. `events` is the branch's game log.
 */
export function readWentBackTo(
  matchId: string,
  branchId: string,
  events: readonly IGameEvent[],
): IWentBackTo | undefined {
  const sqlite = getSQLiteService();
  if (!sqlite.isInitialized()) return undefined;
  const branch = new SQLiteEventHistoryBranchStore(
    sqlite.getDatabase(),
  ).readBranch(matchStreamRef(matchId), branchId);
  // The journal counts from 1 and the battle's own events from 0.
  const last = events.find(
    ({ sequence }) => sequence + 1 === branch?.baseRevision,
  );
  return branch && last
    ? { turn: last.turn, phase: last.phase, at: branch.createdAt }
    : undefined;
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
