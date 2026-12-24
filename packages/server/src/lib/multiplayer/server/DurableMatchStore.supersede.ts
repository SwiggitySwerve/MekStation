/**
 * Logical truncation by moving the live tail into sibling tables.
 *
 * Live uniqueness stays PRIMARY KEY (match_id, sequence). An in-table
 * superseded_at mark cannot share that composite PK with a partial
 * live unique, and dropping the PK broke mp_imported_legacy_events
 * (SQLite FK parent must be UNIQUE/PK) plus any DML that checked it
 * (import, prune, admission).
 *
 * supersedeFrom MOVEs rows at/after the cut into mp_*_superseded
 * (same columns + superseded_at) in one transaction. Live tables stay
 * the original unique space, so live reads need no filter. Sibling
 * tables use rowid identity: a second rewind can reuse a sequence
 * under the same `at` stamp, so (match_id, sequence) cannot be the
 * sibling PK.
 *
 * 15.2 checkpoint law is unchanged: an old-head checkpoint is already
 * unattested by digest against the activated prefix. Read superseded
 * bytes from the sibling table, never from the live log.
 */

import type Database from 'better-sqlite3';

import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { hasCommittedGameEnded } from '@/lib/multiplayer/server/matchTerminalEvent';

import {
  COMMAND_RECEIPT_COLUMNS,
  migrateCommandReceiptIdentity,
  needsCommandReceiptMigration,
  RECEIPTS_SUPERSEDED_TABLE,
} from './DurableMatchStore.commandReceipts';
import {
  ENTRY_PROOF_COLUMNS,
  cutMatchRecord,
} from './DurableMatchStore.record';

export { RECEIPTS_SUPERSEDED_TABLE };

/**
 * The match database's version, stamped on every open. A schema change that an
 * older build must not open raises it; such a build then refuses the file.
 * 2: entries are signed. A version 1 build would add unsigned entries to a
 * signed match.
 */
export const MATCH_STORE_USER_VERSION = 2;

/** Payload and delivery metadata shared by the live and archived outcome. */
export const COMBAT_OUTCOME_COLUMNS = `
    outcome_id     TEXT NOT NULL,
    outcome_version INTEGER NOT NULL,
    outcome_json   TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    published_at   TEXT
`;

export const EVENTS_SUPERSEDED_TABLE = 'mp_match_events_superseded';
const OUTBOX_SUPERSEDED_TABLE = 'mp_match_outbox_superseded';
const OUTCOMES_SUPERSEDED_TABLE = 'mp_combat_outcome_outbox_superseded';

const SUPERSESSION_SIBLING_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS ${EVENTS_SUPERSEDED_TABLE} (
    match_id       TEXT NOT NULL,
    sequence       INTEGER NOT NULL,
    event_json     TEXT NOT NULL,
    superseded_at  TEXT NOT NULL,
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_mp_match_events_superseded_match
    ON ${EVENTS_SUPERSEDED_TABLE}(match_id, sequence);

  CREATE TABLE IF NOT EXISTS ${OUTBOX_SUPERSEDED_TABLE} (
    match_id       TEXT NOT NULL,
    sequence       INTEGER NOT NULL,
    command_id     TEXT NOT NULL,
    event_json     TEXT NOT NULL,
    created_at     TEXT NOT NULL,
    published_at   TEXT,
    superseded_at  TEXT NOT NULL,
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_mp_match_outbox_superseded_match
    ON ${OUTBOX_SUPERSEDED_TABLE}(match_id, sequence);

  CREATE TABLE IF NOT EXISTS ${OUTCOMES_SUPERSEDED_TABLE} (
    match_id TEXT NOT NULL,
    ${COMBAT_OUTCOME_COLUMNS},
    superseded_at TEXT NOT NULL,
    superseded_from_sequence INTEGER NOT NULL,
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_mp_combat_outcome_outbox_superseded_match
    ON ${OUTCOMES_SUPERSEDED_TABLE}(match_id);

  CREATE TABLE IF NOT EXISTS ${RECEIPTS_SUPERSEDED_TABLE} (
    ${COMMAND_RECEIPT_COLUMNS},
    superseded_at  TEXT NOT NULL,
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
  CREATE INDEX IF NOT EXISTS idx_mp_command_receipts_superseded_match
    ON ${RECEIPTS_SUPERSEDED_TABLE}(match_id, last_revision);
  CREATE INDEX IF NOT EXISTS idx_mp_command_receipts_superseded_command
    ON ${RECEIPTS_SUPERSEDED_TABLE}(command_id, match_id);
`;

function tableExists(db: Database.Database, table: string): boolean {
  const row = db
    .prepare(
      `SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ?`,
    )
    .get(table) as { ok: number } | undefined;
  return row !== undefined;
}

/**
 * A rewind needs every sibling table and compatible receipt columns.
 */
export function matchStoreNeedsSupersessionMigrate(
  db: Database.Database,
): boolean {
  return (
    !tableExists(db, EVENTS_SUPERSEDED_TABLE) ||
    !tableExists(db, OUTBOX_SUPERSEDED_TABLE) ||
    !tableExists(db, OUTCOMES_SUPERSEDED_TABLE) ||
    !tableExists(db, RECEIPTS_SUPERSEDED_TABLE) ||
    needsCommandReceiptMigration(db)
  );
}

function stampSupersessionUserVersion(db: Database.Database): void {
  db.pragma(`user_version = ${MATCH_STORE_USER_VERSION}`);
}

export function migrateMatchStoreSupersession(db: Database.Database): void {
  db.transaction(() => {
    db.exec(SUPERSESSION_SIBLING_SCHEMA_SQL);
    migrateCommandReceiptIdentity(db);
    // Drop the former partial indexes without rebuilding live primary keys.
    db.exec(`
      DROP INDEX IF EXISTS idx_mp_match_events_live;
      DROP INDEX IF EXISTS idx_mp_match_outbox_live;
    `);
    stampSupersessionUserVersion(db);
  })();
}

/**
 * An ordinary ending and its result commit together. A notification
 * timestamp does not establish campaign delivery. Retain the exact row
 * for audit only when this cut actually removes the ending.
 */
function archiveCutOutcome(
  db: Database.Database,
  matchId: string,
  fromSequence: number,
  at: string,
): void {
  const result = db
    .prepare('SELECT 1 FROM mp_combat_outcome_outbox WHERE match_id = ?')
    .get(matchId);
  if (!result) return;
  const tail = db
    .prepare<[string, number], Pick<IGameEvent, 'type'>>(
      `SELECT json_extract(event_json, '$.type') AS type
       FROM mp_match_events WHERE match_id = ? AND sequence >= ?`,
    )
    .iterate(matchId, fromSequence);
  if (!hasCommittedGameEnded(tail)) return;

  db.prepare(
    `INSERT INTO ${OUTCOMES_SUPERSEDED_TABLE}
       (match_id, outcome_id, outcome_version, outcome_json, created_at,
        published_at, superseded_at, superseded_from_sequence)
     SELECT match_id, outcome_id, outcome_version, outcome_json, created_at,
            published_at, ?, ?
       FROM mp_combat_outcome_outbox WHERE match_id = ?`,
  ).run(at, fromSequence, matchId);
  db.prepare('DELETE FROM mp_combat_outcome_outbox WHERE match_id = ?').run(
    matchId,
  );
}

/**
 * Move the live tail from `fromSequence` inclusive. Idempotent when
 * the live tail is already empty. `fromSequence` is the first
 * discarded store sequence (revision = sequence + 1).
 * Viewer resume data belongs to the superseded stream as a whole:
 * rewind replay renumbers even retained events from zero. Unlike
 * authority history, these disposable rows need no sibling archive.
 */
export function supersedeMatchStoreFrom(
  db: Database.Database,
  matchId: string,
  fromSequence: number,
  at: string,
  mode: 'rewind' | 'coordinated-replacement' = 'rewind',
): void {
  db.transaction(() => {
    // The coordinated correction owns its delivered slot and must be
    // able to adopt it or update it in place in the enclosing transaction.
    if (mode === 'rewind') archiveCutOutcome(db, matchId, fromSequence, at);
    db.prepare(`DELETE FROM mp_viewer_delivery WHERE match_id = ?`).run(
      matchId,
    );
    db.prepare(`DELETE FROM mp_viewer_delivery_ack WHERE match_id = ?`).run(
      matchId,
    );

    db.prepare(
      `INSERT INTO ${EVENTS_SUPERSEDED_TABLE}
         (match_id, sequence, event_json, superseded_at,
          ${ENTRY_PROOF_COLUMNS})
       SELECT match_id, sequence, event_json, ?, ${ENTRY_PROOF_COLUMNS}
         FROM mp_match_events
        WHERE match_id = ? AND sequence >= ?`,
    ).run(at, matchId, fromSequence);
    db.prepare(
      `DELETE FROM mp_match_events
        WHERE match_id = ? AND sequence >= ?`,
    ).run(matchId, fromSequence);
    cutMatchRecord(db, matchId, fromSequence);

    db.prepare(
      `INSERT INTO ${OUTBOX_SUPERSEDED_TABLE}
         (match_id, sequence, command_id, event_json, created_at,
          published_at, superseded_at)
       SELECT match_id, sequence, command_id, event_json, created_at,
              published_at, ?
         FROM mp_match_outbox
        WHERE match_id = ? AND sequence >= ?`,
    ).run(at, matchId, fromSequence);
    db.prepare(
      `DELETE FROM mp_match_outbox
        WHERE match_id = ? AND sequence >= ?`,
    ).run(matchId, fromSequence);

    // Preserve request identity across a rewind so its retries can be refused.
    db.prepare(
      `INSERT INTO ${RECEIPTS_SUPERSEDED_TABLE}
         (match_id, command_id, actor_id, first_revision, last_revision,
          event_count, fingerprint, post_digest, committed_at,
          intent_fingerprint, served_branch_id, superseded_at)
       SELECT match_id, command_id, actor_id, first_revision, last_revision,
              event_count, fingerprint, post_digest, committed_at,
              intent_fingerprint, served_branch_id, ?
         FROM mp_command_receipts
        WHERE match_id = ? AND last_revision >= ?`,
    ).run(at, matchId, fromSequence);
    db.prepare(
      `DELETE FROM mp_command_receipts
        WHERE match_id = ? AND last_revision >= ?`,
    ).run(matchId, fromSequence);
  })();
}

/**
 * Drop sibling rows for matches about to be pruned. CASCADE from
 * mp_matches would also clear them; an explicit delete keeps prune
 * from failing if a sibling FK is missing or foreign_keys is off.
 */
export function deleteSupersededRowsForMatches(
  db: Database.Database,
  matchIds: readonly string[],
): void {
  if (matchIds.length === 0) return;
  const deleteEvents = db.prepare(
    `DELETE FROM ${EVENTS_SUPERSEDED_TABLE} WHERE match_id = ?`,
  );
  const deleteOutbox = db.prepare(
    `DELETE FROM ${OUTBOX_SUPERSEDED_TABLE} WHERE match_id = ?`,
  );
  const deleteReceipts = db.prepare(
    `DELETE FROM ${RECEIPTS_SUPERSEDED_TABLE} WHERE match_id = ?`,
  );
  const deleteOutcomes = db.prepare(
    `DELETE FROM ${OUTCOMES_SUPERSEDED_TABLE} WHERE match_id = ?`,
  );
  for (const matchId of matchIds) {
    deleteEvents.run(matchId);
    deleteOutbox.run(matchId);
    deleteReceipts.run(matchId);
    deleteOutcomes.run(matchId);
  }
}

export interface ISupersededMatchEventRow {
  readonly matchId: string;
  readonly sequence: number;
  readonly eventJson: string;
  readonly supersededAt: string;
}

/** Sibling read for 15.2 / replay of superseded bytes. */
export function readSupersededMatchEvents(
  db: Database.Database,
  matchId: string,
): readonly ISupersededMatchEventRow[] {
  if (!tableExists(db, EVENTS_SUPERSEDED_TABLE)) return [];
  const rows = db
    .prepare(
      `SELECT match_id, sequence, event_json, superseded_at
         FROM ${EVENTS_SUPERSEDED_TABLE}
        WHERE match_id = ?
        ORDER BY sequence ASC, rowid ASC`,
    )
    .all(matchId) as Array<{
    match_id: string;
    sequence: number;
    event_json: string;
    superseded_at: string;
  }>;
  return rows.map((row) => ({
    matchId: row.match_id,
    sequence: row.sequence,
    eventJson: row.event_json,
    supersededAt: row.superseded_at,
  }));
}
