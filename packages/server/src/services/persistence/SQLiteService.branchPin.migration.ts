import type Database from 'better-sqlite3';

import {
  columnsOf,
  keepTriggersAndIndexes,
  rebuildTable,
  tableSql,
} from './sqliteSchema';

/**
 * Lift the journal's root-branch pin: the schema admits any non-empty branch id,
 * and the effective-head guard decides which id a stream accepts.
 *
 * `PRAGMA foreign_keys = OFF` does nothing inside the runner's transaction, so
 * rows that point at a rebuilt table are set aside and put back. Rebuilding only
 * the parents under `defer_foreign_keys` fails at commit, and `writable_schema`
 * is refused. The new table text is derived from the stored DDL, and triggers
 * and indexes come back from their stored text.
 */

const OLD_CHECK = "CHECK (branch_id = 'root')";
const NEW_CHECK = 'CHECK (length(trim(branch_id)) > 0)';

/** The three tables carrying the pin, parents before children. */
const PINNED_TABLES = [
  'event_journal_batches',
  'event_journal_events',
  'event_journal_stream_heads',
] as const;

/**
 * Rows that must be parked before a rebuild: everything whose foreign key
 * points at a table being dropped, child-first.
 */
const PARKED_TABLES = [
  'event_journal_entity_refs',
  'event_journal_causations',
  'event_journal_events',
] as const;

/** Triggers that would abort the parking deletes. */
const BLOCKING_TRIGGERS = [
  'event_journal_entity_refs_no_delete',
  'event_journal_causations_no_delete',
  'event_journal_events_no_delete',
] as const;

export const JOURNAL_BRANCH_PIN_MIGRATION = {
  version: 26,
  name: 'event_journal_branch_pin_lift',
  up: (db: Database.Database): void => {
    // Idempotent: a re-run after a lost migrations record must not fail.
    if (!tableSql(db, PINNED_TABLES[0]).includes(OLD_CHECK)) return;

    // Effective inside a transaction, unlike `foreign_keys` - see header.
    db.exec('PRAGMA defer_foreign_keys = ON');

    const restore = keepTriggersAndIndexes(db, 'event_journal_%');

    // 1. Drop the guards that would abort the parking deletes. They are
    //    recreated from their captured text below, so the catalog is
    //    unchanged by the time anything else can observe it.
    for (const trigger of BLOCKING_TRIGGERS) {
      db.exec(`DROP TRIGGER IF EXISTS ${trigger}`);
    }

    // 2. Park every referencing row, child-first, and empty the tables.
    const parkedColumns = new Map<string, string>();
    for (const table of PARKED_TABLES) {
      const columns = columnsOf(db, table).join(', ');
      parkedColumns.set(table, columns);
      db.exec(
        `CREATE TEMP TABLE park_${table} AS SELECT ${columns} FROM ${table}`,
      );
      db.exec(`DELETE FROM ${table}`);
    }

    // 3. Rebuild the pinned tables. `event_journal_events` is empty at
    //    this point (parked above), so its own rebuild copies nothing and
    //    its rows come back in step 4 with the rest.
    for (const table of PINNED_TABLES) {
      if (!tableSql(db, table).includes(OLD_CHECK)) {
        throw new Error(
          `${table} does not carry the root pin; refusing to guess`,
        );
      }
      rebuildTable(db, table, `${table}__branch26`, OLD_CHECK, NEW_CHECK);
    }

    // 4. Reinstate the parked rows, parents before children.
    for (const table of [...PARKED_TABLES].reverse()) {
      const columns = parkedColumns.get(table) as string;
      db.exec(
        `INSERT INTO ${table} (${columns}) SELECT ${columns} FROM park_${table}`,
      );
      db.exec(`DROP TABLE park_${table}`);
    }

    // 5. Recreate every trigger and index the rebuild dropped, from the
    //    text it was created with. Bodies identical, not just names.
    restore();

    // 6. Nothing may dangle. Asserted INSIDE the transaction, so a
    //    violation rolls the whole migration back rather than committing
    //    a journal whose references no longer resolve.
    const violations = db.pragma('foreign_key_check') as unknown[];
    if (violations.length > 0) {
      throw new Error(
        `Branch pin lift left ${violations.length} dangling reference(s); rolling back`,
      );
    }
  },
};
