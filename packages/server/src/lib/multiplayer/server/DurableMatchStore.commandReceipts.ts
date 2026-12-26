/**
 * Command receipt storage and read-only projections for offline recovery.
 */
import type Database from 'better-sqlite3';

import type { IMatchCommandReceipt } from '@/lib/multiplayer/server/matchCommandBatchTypes';

import { commandRequestFields } from './matchCommandBatch';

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
  /** Absent on a copied file that predates the column; NULL on old rows. */
  readonly intent_fingerprint?: string | null;
  readonly served_branch_id?: string | null;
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
    // Omitted rather than undefined so legacy receipts keep their shape.
    ...commandRequestFields({
      intentFingerprint: row.intent_fingerprint ?? undefined,
      servedBranchId: row.served_branch_id ?? undefined,
    }),
  };
}

export const RECEIPTS_SUPERSEDED_TABLE = 'mp_command_receipts_superseded';
const receiptTables = ['mp_command_receipts', RECEIPTS_SUPERSEDED_TABLE];
const identityColumns = ['intent_fingerprint', 'served_branch_id'];

/** Kept identical so a rewind can move a receipt without rewriting it. */
export const COMMAND_RECEIPT_COLUMNS = `
    match_id           TEXT NOT NULL,
    command_id         TEXT NOT NULL,
    actor_id           TEXT NOT NULL,
    first_revision     INTEGER NOT NULL,
    last_revision      INTEGER NOT NULL,
    event_count        INTEGER NOT NULL,
    fingerprint        TEXT NOT NULL,
    post_digest        TEXT,
    committed_at       TEXT NOT NULL,
    ${identityColumns.map((column) => `${column} TEXT`).join(',\n    ')}`;

function missingReceiptColumns(db: Database.Database) {
  return receiptTables.flatMap((table) => {
    const columns = db.prepare(`PRAGMA table_info(${table})`).all() as {
      name: string;
    }[];
    if (columns.length === 0) return [];
    return identityColumns
      .filter((name) => !columns.some((column) => column.name === name))
      .map((name) => ({ table, name }));
  });
}

/** Upgrade each missing nullable column independently on live and archived receipts. */
export function migrateCommandReceiptIdentity(db: Database.Database): void {
  for (const { table, name } of missingReceiptColumns(db)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${name} TEXT`);
  }
}

/** One indexed lookup distinguishes missing, legacy and external ids.
 * Prefer a fingerprinted receipt if older archives reused the same id. */
export function readSupersededCommand(
  db: Database.Database,
  matchId: string,
  commandId: string,
  actorId?: string,
): Pick<IMatchCommandReceipt, 'intentFingerprint'> | undefined {
  const row = db
    .prepare(
      `SELECT MAX(intent_fingerprint) AS fingerprint FROM ${RECEIPTS_SUPERSEDED_TABLE}
        WHERE match_id = ? AND command_id = ?
        AND (? IS NULL OR (actor_id = ? AND intent_fingerprint IS NOT NULL))
        HAVING COUNT(*) > 0`,
    )
    .get(matchId, commandId, actorId ?? null, actorId ?? null) as
    | { fingerprint: string | null }
    | undefined;
  if (row === undefined) return undefined;
  return row.fingerprint === null ? {} : { intentFingerprint: row.fingerprint };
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

/** A durable match receipt reserves a global journal id even while the
 * second database is unavailable. Each lookup uses a command-first index. */
export function anotherMatchHoldsCommand(
  db: Database.Database,
  matchId: string,
  commandId: string,
): boolean {
  return receiptTables.some(
    (table) =>
      db
        .prepare(
          `SELECT 1 FROM ${table} WHERE command_id = ? AND match_id <> ? LIMIT 1`,
        )
        .get(commandId, matchId) !== undefined,
  );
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

export function readCommandActors(
  db: Database.Database,
  matchId: string,
): string[] {
  const rows = db
    .prepare(
      'SELECT DISTINCT actor_id FROM mp_command_receipts WHERE match_id = ? AND command_id <> ?',
    )
    .all(matchId, `create:${matchId}`) as { actor_id: string }[];
  return rows.map((row) => row.actor_id);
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
