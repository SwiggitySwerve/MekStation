/**
 * Shared read-only command receipt projection for the live match store and
 * offline recovery. The caller owns the database and its transactions.
 * @spec openspec/specs/game-session-management/spec.md
 */
import type Database from 'better-sqlite3';

import type { IMatchCommandReceipt } from './matchCommandBatch';

interface ICommandReceiptRow {
  readonly match_id: string;
  readonly command_id: string;
  readonly actor_id: string;
  readonly first_revision: number;
  readonly last_revision: number;
  readonly event_count: number;
  readonly fingerprint: string;
  readonly post_digest: string | null;
  readonly committed_at: string;
}

/** Row -> receipt. Kept next to the row shape so they change together. */
function receiptFrom(row: ICommandReceiptRow): IMatchCommandReceipt {
  return {
    commandId: row.command_id,
    actorId: row.actor_id,
    matchId: row.match_id,
    firstRevision: row.first_revision,
    lastRevision: row.last_revision,
    eventCount: row.event_count,
    fingerprint: row.fingerprint,
    expectedPostStateDigest: row.post_digest,
    committedAt: row.committed_at,
  };
}

export function readCommandReceipt(
  db: Database.Database,
  matchId: string,
  commandId: string,
): IMatchCommandReceipt | null {
  const row = db
    .prepare(
      'SELECT * FROM mp_command_receipts WHERE match_id = ? AND command_id = ?',
    )
    .get(matchId, commandId) as ICommandReceiptRow | undefined;
  return row ? receiptFrom(row) : null;
}

export function readLastCommandReceipt(
  db: Database.Database,
  matchId: string,
): IMatchCommandReceipt | null {
  const row = db
    .prepare(
      'SELECT * FROM mp_command_receipts WHERE match_id = ? ORDER BY last_revision DESC LIMIT 1',
    )
    .get(matchId) as ICommandReceiptRow | undefined;
  return row ? receiptFrom(row) : null;
}

export function readCommandReceipts(
  db: Database.Database,
  matchId: string,
  fromRevision?: number,
): IMatchCommandReceipt[] {
  const rows =
    fromRevision === undefined
      ? db
          .prepare('SELECT * FROM mp_command_receipts WHERE match_id = ?')
          .all(matchId)
      : db
          .prepare(
            `SELECT * FROM mp_command_receipts
         WHERE match_id = ? AND last_revision >= ?
         ORDER BY first_revision, last_revision`,
          )
          .all(matchId, fromRevision);
  return (rows as ICommandReceiptRow[]).map(receiptFrom);
}
