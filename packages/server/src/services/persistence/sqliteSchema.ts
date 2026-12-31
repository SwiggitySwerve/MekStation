/**
 * Questions about a database's own schema, and the table rebuild SQLite needs
 * because it cannot change a CHECK in place. A leaf: stores that must stay
 * out of the service graph import it too.
 */
import type Database from 'better-sqlite3';

/** Whether the main schema holds a table called `name`. */
export function tableExists(db: Database.Database, name: string): boolean {
  return !!db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
    .get(name);
}

/**
 * A text that differs after any committed change to the database.
 * data_version sees commits by other connections. On the same handle,
 * total_changes sees row writes and the header fields cover schema updates.
 */
export function databaseVersion(db: Database.Database): string {
  return [
    db.pragma('data_version', { simple: true }),
    db.prepare('SELECT total_changes()').pluck().get(),
    db.pragma('schema_version', { simple: true }),
    db.pragma('user_version', { simple: true }),
    db.pragma('application_id', { simple: true }),
  ].join(':');
}

/** The stored DDL of one table; throws when there is no such table. */
export function tableSql(db: Database.Database, table: string): string {
  const row = db
    .prepare(`SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?`)
    .get(table) as { sql: string } | undefined;
  if (row === undefined) throw new Error(`Missing table ${table}`);
  return row.sql;
}

/** A table's column names, in declared order. */
export function columnsOf(db: Database.Database, table: string): string[] {
  const rows = db.pragma(`table_info(${table})`) as { name: string }[];
  return rows.map((row) => row.name);
}

interface ISchemaObject {
  readonly name: string;
  readonly sql: string;
}

function ownedObjects(db: Database.Database, tables: string): ISchemaObject[] {
  return db
    .prepare(
      `SELECT name, sql FROM sqlite_master
       WHERE type IN ('trigger', 'index')
         AND sql IS NOT NULL
         AND tbl_name LIKE ?
       ORDER BY name`,
    )
    .all(tables) as ISchemaObject[];
}

/**
 * Notes every trigger and index of the tables matching the LIKE pattern
 * `tables`, with its stored text, and returns the step that recreates the
 * ones missing by then, word for word. Implicit indexes have no stored text
 * and come back with their table.
 */
export function keepTriggersAndIndexes(
  db: Database.Database,
  tables: string,
): () => void {
  const objects = ownedObjects(db, tables);
  return () => {
    const surviving = new Set(ownedObjects(db, tables).map((o) => o.name));
    for (const object of objects) {
      if (!surviving.has(object.name)) db.exec(object.sql);
    }
  };
}

/**
 * Rebuilds `table` from its stored DDL with only `oldClause` swapped for
 * `newClause`, rows copied. Throws when the swap did not take, because a
 * replace that matched nothing would keep the old rule and report success.
 * The table's triggers and indexes go with it: `keepTriggersAndIndexes`.
 */
export function rebuildTable(
  db: Database.Database,
  table: string,
  staging: string,
  oldClause: string,
  newClause: string,
): void {
  const widened = tableSql(db, table)
    .replace(`CREATE TABLE ${table}`, `CREATE TABLE ${staging}`)
    .replace(oldClause, newClause);
  if (widened.includes(oldClause) || !widened.includes(newClause)) {
    throw new Error(`${table} CHECK rewrite did not apply cleanly`);
  }
  const columns = columnsOf(db, table).join(', ');
  db.exec(widened);
  db.exec(
    `INSERT INTO ${staging} (${columns}) SELECT ${columns} FROM ${table}`,
  );
  db.exec(`DROP TABLE ${table}`);
  db.exec(`ALTER TABLE ${staging} RENAME TO ${table}`);
}
