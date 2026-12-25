/**
 * The tables and proof columns of the signed record, and what takes a record
 * away again. `DurableMatchStore.record.ts` writes and reads them.
 */

import type Database from 'better-sqlite3';

import { provenRecords } from './matchRecordProven';

/** The proof columns, on the live and on the superseded event table. */
export const ENTRY_PROOF_COLUMNS = 'digest, state_digest, signer, signature';

/**
 * `kept_from` says where a record that another device leads was taken from;
 * this computer never signs one.
 *
 * The signing key stays with this computer: Export Data removes it from the
 * copy and an import keeps the one that was here (`dataExport.ts`).
 */
const MATCH_RECORD_SCHEMA_SQL = `
  CREATE TABLE IF NOT EXISTS mp_match_records (
    match_id       TEXT PRIMARY KEY,
    header_json    TEXT,
    last_sequence  INTEGER NOT NULL DEFAULT -1,
    kept_from      TEXT,
    FOREIGN KEY (match_id) REFERENCES mp_matches(match_id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS mp_device_signing_key (
    id           INTEGER PRIMARY KEY CHECK (id = 1),
    public_key   TEXT NOT NULL,
    private_key  TEXT NOT NULL,
    created_at   TEXT NOT NULL
  );
`;

/** Adds the proof columns, `kept_from` and the tables. Existing rows stay without a proof. */
export function migrateMatchRecords(
  db: Database.Database,
  eventTables: readonly string[],
): void {
  db.transaction(() => {
    db.exec(MATCH_RECORD_SCHEMA_SQL);
    const addTextColumns = (table: string, columns: readonly string[]) => {
      const present = new Set(
        (db.pragma(`table_info(${table})`) as { name: string }[]).map(
          ({ name }) => name,
        ),
      );
      for (const column of columns) {
        if (!present.has(column))
          db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT`);
      }
    };
    addTextColumns('mp_match_records', ['kept_from']);
    for (const table of eventTables)
      addTextColumns(table, ENTRY_PROOF_COLUMNS.split(', '));
  })();
}

/** An imported log was not written here, so its match loses its record. */
export function dropMatchRecord(db: Database.Database, matchId: string): void {
  db.prepare('DELETE FROM mp_match_records WHERE match_id = ?').run(matchId);
  provenRecords(db).delete(matchId);
}

/** The record ends before the first row a rewind moved aside. */
export function cutMatchRecord(
  db: Database.Database,
  matchId: string,
  fromSequence: number,
): void {
  db.prepare(
    `UPDATE mp_match_records SET last_sequence = MIN(last_sequence, ?)
      WHERE match_id = ?`,
  ).run(fromSequence - 1, matchId);
  provenRecords(db).delete(matchId);
}
