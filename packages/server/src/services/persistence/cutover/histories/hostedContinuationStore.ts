/**
 * The read-only slice of the match store that recovery's rollback-reader
 * owner consults (`selectRecoveredMatchRollbackReader`): the authority
 * baseline, the stream's branch head, the last command receipt and, for a
 * rewound head, the campaign handle and the live match log its generation
 * proof reads (`proveRewoundEffectiveGeneration`). Reads
 * come from the copied handles through owner readers or the link reader;
 * every write method throws, so nothing reaches either copy.
 *
 * `DurableMatchStore` cannot serve here: it opens by path and migrates.
 *
 * @spec openspec/changes/adopt-combat-journal-cutover-and-gm-rewind/design.md (S3)
 * @spec openspec/specs/event-store/spec.md
 */
import type { IMatchStore } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchCommandReceipt } from '@/lib/multiplayer/server/matchCommandBatchTypes';
import type { IGameEvent } from '@/types/gameplay';

import { SQLiteEventHistoryBranchStore } from '@/lib/events/journal/SQLiteEventHistoryBranchStore';
import {
  readCommandReceipts as readStoredReceipts,
  readLastCommandReceipt,
} from '@/lib/multiplayer/server/DurableMatchStore.commandReceipts';
import { readJournalAuthorityBaseline } from '@/lib/multiplayer/server/DurableMatchStore.journalAuthorityBaseline';

import type { SqliteLinkReader } from '../links/sqliteLinkReader';

function refuseWrite(): never {
  throw new Error('Hosted continuation verification never writes');
}

export function readCommandReceipts(
  matches: SqliteLinkReader,
  matchId: string,
): IMatchCommandReceipt[] {
  return matches.has('mp_command_receipts')
    ? readStoredReceipts(matches.ownerReadHandle(), matchId)
    : [];
}

/**
 * The match store as recovery's rollback-reader selection sees it. The
 * campaign reader is the capability database the live store binds.
 */
export function rollbackReaderStore(
  matches: SqliteLinkReader,
  campaign: SqliteLinkReader,
): IMatchStore {
  const branches = new SQLiteEventHistoryBranchStore(campaign.handle);
  const port = {
    getJournalAuthorityBaseline: (matchId: string) =>
      matches.has('mp_journal_authority_baseline')
        ? readJournalAuthorityBaseline(matches.ownerReadHandle(), matchId)
        : null,
    insertJournalAuthorityBaseline: refuseWrite,
    isCapabilityDbAvailable: () => true,
    readBranch: branches.readBranch.bind(branches),
    requireBranch: branches.requireBranch.bind(branches),
    readEffectiveHead: branches.readEffectiveHead.bind(branches),
    requireEffectiveHead: branches.requireEffectiveHead.bind(branches),
    createBranch: refuseWrite,
    transitionBranchStatus: refuseWrite,
    getLastCommandReceipt: async (matchId: string) =>
      matches.has('mp_command_receipts')
        ? readLastCommandReceipt(matches.ownerReadHandle(), matchId)
        : null,
    // The proof only reads and prepares statements on this handle.
    capabilityDatabase: () => campaign.ownerReadHandle(),
    getEvents: async (matchId: string, fromSeq = 0) =>
      (
        matches
          .ownerReadHandle()
          .prepare(
            `SELECT event_json FROM mp_match_events
              WHERE match_id = ? AND sequence >= ? ORDER BY sequence`,
          )
          .all(matchId, fromSeq) as { readonly event_json: string }[]
      ).map((row) => JSON.parse(row.event_json) as IGameEvent),
  };
  // The owner reads only the members above; any other call fails loudly.
  return port as unknown as IMatchStore;
}
