/** Match lifecycle completion is a projection of committed terminal events. */
import type Database from 'better-sqlite3';

import type {
  IMatchMeta,
  IMatchStore,
} from '@/lib/multiplayer/server/IMatchStore';
import type { MatchRecordCheck } from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { readEffectiveStreamHead } from '@/lib/events/journal/EventHistoryEffectiveStreamHead';
import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import { revisionForMatchSequence } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { isLivePathBranchId } from '@/lib/multiplayer/server/matchAuthorityBaseline';
import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';
// Not HostedEncounterLink: its solo-battle imports must stay out of this graph.
import {
  completeHostedEncounter,
  type HostedEncounterCompletion,
  listUnfinishedHostedEncounterMatchIds,
} from '@/services/encounter/hostedEncounterCompletion';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { logger } from '@/utils/logger';

import { matchStreamRef } from './history/GmCombatRewindPreview';
import { consultMatchRecoveryJournalHead } from './MatchRecoveryJournalHead';

export { hasCommittedGameEnded };

/**
 * Never call with speculative engine events: the whole command must be durable.
 * Reached by journal commit, journal duplicate resume, legacy dispatch,
 * forfeit, an expired reconnect time and boot repair. Host `closeMatch` calls `store.closeMatch` directly and must
 * never reach this.
 */
export async function markMatchCompleted(
  store: IMatchStore,
  matchId: string,
  committedEvents: readonly IGameEvent[],
): Promise<boolean> {
  if (!hasCommittedGameEnded(committedEvents)) return false;
  // Store completion only. Host teardown has a separate outcome safety net.
  await store.closeMatch(matchId);
  // After the close: a link committed concurrently either is seen here or
  // sees the closed match and completes itself (hosted-link route).
  completeLinkedEncounterForMatch(matchId);
  await recordFinishedBattle(store, matchId);
  return true;
}

/**
 * Put a finished co-op mission on its campaign, and any finished hosted battle
 * in the Replay Library. Loaded on demand: both read the battle through this
 * module.
 */
async function recordFinishedBattle(
  store: IMatchStore,
  matchId: string,
): Promise<void> {
  const meta = await readMatchMeta(store, matchId);
  if (!meta) return;
  if (meta.coopMission) {
    const { settleCoopMission } = await import('./coopBattleSettlement');
    await settleCoopMission(store, meta);
  }
  const { publishMatchReplay } = await import('./publishMatchReplay');
  await publishMatchReplay(store, meta);
}

/**
 * Complete the repository encounter linked to this match, if any. Non-fatal:
 * a failure is logged and the match stays closed. Recovery skips completed
 * matches; boot repair (`repairHostedEncounterCompletions`) and a hosted-link
 * retry finish it later.
 */
function completeLinkedEncounterForMatch(
  matchId: string,
  db?: Database.Database,
): void {
  try {
    const database = db ?? openEncounterDatabase();
    if (database) completeHostedEncounter(database, matchId);
  } catch (error) {
    logger.error(
      `[matchCompletion] hosted encounter completion failed for ${matchId}`,
      error,
    );
  }
}

/**
 * The committed events on the match's effective history, or null when the
 * durable stores disagree about where it ends or the match's signed record is
 * damaged: no result is taken from such a battle. Superseded rows are never
 * live (`getEvents`). A rewound stream ends at its effective journal head,
 * even while the old tail still waits for the fold to move it aside; any
 * other stream is bounded the way restart recovery bounds it.
 *
 * `record` is the check of the signed record, by default a full one.
 */
export async function readEffectiveCommittedEvents(
  store: IMatchStore,
  matchId: string,
  record: MatchRecordCheck | null | undefined = store.checkMatchRecord?.(
    matchId,
  ),
): Promise<readonly IGameEvent[] | null> {
  if (record?.kind === 'broken') {
    logger.error(
      `[matchCompletion] the record of match ${matchId} is damaged: ${record.message}`,
    );
    return null;
  }
  const rewoundRevision = rewoundHeadRevision(matchId);
  if (rewoundRevision !== null)
    return (await store.getEvents(matchId)).filter(
      (event) => revisionForMatchSequence(event.sequence) <= rewoundRevision,
    );
  const consult = await consultMatchRecoveryJournalHead(store, matchId);
  if (consult.kind === 'diverged') return null;
  return consult.kind === 'journal' ? consult.events : store.getEvents(matchId);
}

/** The effective head revision of a stream rewound off the live path. */
function rewoundHeadRevision(matchId: string): number | null {
  const db = openEncounterDatabase();
  if (!db) return null;
  const branches = new SQLiteEventHistoryBranchStore(db);
  const stream = matchStreamRef(matchId);
  const head = branches.readEffectiveHead(stream);
  if (head === null || isLivePathBranchId(head.branchId)) return null;
  return readEffectiveStreamHead(db, branches, stream).revision;
}

async function readMatchMeta(
  store: IMatchStore,
  matchId: string,
): Promise<IMatchMeta | null> {
  try {
    return await store.getMatchMeta(matchId);
  } catch (error) {
    // REST and server.js load separate class graphs around the shared store.
    if (error instanceof Error && error.name === 'MatchNotFoundError')
      return null;
    throw error;
  }
}

/**
 * The terminal rule for completing a link after the fact: the match is
 * closed AND its effective history holds a committed `GameEnded`. Host
 * teardown closes without one; a rewind can cut one away.
 */
async function hasEffectiveCommittedGameEnded(
  store: IMatchStore,
  matchId: string,
): Promise<boolean> {
  if ((await readMatchMeta(store, matchId))?.status !== 'completed')
    return false;
  const events = await readEffectiveCommittedEvents(store, matchId);
  return events !== null && hasCommittedGameEnded(events);
}

export type HostedEncounterRepair =
  | 'not-ended'
  | 'failed'
  | HostedEncounterCompletion;

/**
 * Complete the encounter linked to an ended match. The hosted-link route and
 * boot repair both decide through `hasEffectiveCommittedGameEnded`. Non-fatal:
 * a refusal or read failure is logged and writes nothing.
 */
export async function completeHostedEncounterIfEnded(
  store: IMatchStore,
  matchId: string,
  db: Database.Database,
): Promise<HostedEncounterRepair> {
  try {
    if (!(await hasEffectiveCommittedGameEnded(store, matchId)))
      return 'not-ended';
    return completeHostedEncounter(db, matchId);
  } catch (error) {
    logger.error(
      `[matchCompletion] hosted encounter repair failed for ${matchId}`,
      error,
    );
    return 'failed';
  }
}

export interface IHostedEncounterRepairResult {
  readonly completed: readonly string[];
  readonly failed: readonly string[];
}

/**
 * Boot repair for completions that failed after the match closed: recovery
 * rebuilds active matches only, so nothing else revisits them. Visits links
 * whose encounter this match has not completed; idempotent, so a second run
 * finds nothing to write.
 */
export async function repairHostedEncounterCompletions(
  store: IMatchStore,
): Promise<IHostedEncounterRepairResult> {
  const completed: string[] = [];
  const failed: string[] = [];
  const db = openEncounterDatabase();
  if (!db) return { completed, failed };
  let matchIds: readonly string[];
  try {
    matchIds = listUnfinishedHostedEncounterMatchIds(db);
  } catch (error) {
    logger.error(
      '[matchCompletion] hosted encounter repair scan failed',
      error,
    );
    return { completed, failed };
  }
  for (const matchId of matchIds) {
    const outcome = await completeHostedEncounterIfEnded(store, matchId, db);
    if (outcome === 'completed') completed.push(matchId);
    else if (outcome === 'failed') failed.push(matchId);
  }
  return { completed, failed };
}

/** An unopened encounter database cannot hold a link. */
function openEncounterDatabase(): Database.Database | null {
  const sqlite = getSQLiteService();
  return sqlite.isInitialized() ? sqlite.getDatabase() : null;
}
