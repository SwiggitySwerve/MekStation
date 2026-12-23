/**
 * Read-only table access for the link inventory. Every statement is
 * prepared through `readOnlyStatement`, which refuses anything SQLite does
 * not report as read-only, so the inventory can never write to a handle.
 * Rows are addressed and hashed with the copy owner's canonical encoding,
 * so each table digest here equals that table's `contentHash` in
 * `inventorySqliteDatabase`.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type Database from 'better-sqlite3';

import {
  encodeSqliteTuple,
  hashSortedLines,
  sha256Hex,
} from '../sqlite/sqliteCanonical';
import {
  type ISqliteLinkTableDigest,
  type ISqliteRecordRef,
  type SqliteLinkStore,
} from './sqliteLinkTypes';

export type SqliteCell = string | number | bigint | Uint8Array | null;

export interface ISqliteLinkRow {
  readonly ref: ISqliteRecordRef;
  readonly cells: Readonly<Record<string, SqliteCell>>;
}

export interface ISqliteLinkTable {
  readonly store: SqliteLinkStore;
  readonly name: string;
  readonly present: boolean;
  readonly rows: readonly ISqliteLinkRow[];
}

interface IColumnRow {
  readonly name: string;
  readonly pk: number;
  readonly hidden: number;
}

/** Thrown instead of preparing a statement that could write. */
export class ReadOnlyViolation extends Error {
  constructor() {
    super('The link inventory only runs read-only statements');
  }
}

export function readOnlyStatement(
  db: Database.Database,
  sql: string,
): Database.Statement {
  const statement = db.prepare(sql);
  if (!statement.readonly) throw new ReadOnlyViolation();
  return statement;
}

/** A JSON object, or null for anything else. */
export function parseJsonObject<T>(value: string | null): T | null {
  if (value === null) return null;
  try {
    const parsed: unknown = JSON.parse(value);
    return parsed && typeof parsed === 'object' ? (parsed as T) : null;
  } catch {
    return null;
  }
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

/** Integers inside the safe range read as numbers; larger stay exact. */
function toCell(value: unknown): SqliteCell {
  if (typeof value === 'bigint') {
    return value >= BigInt(Number.MIN_SAFE_INTEGER) &&
      value <= BigInt(Number.MAX_SAFE_INTEGER)
      ? Number(value)
      : value;
  }
  return value as SqliteCell;
}

export class SqliteLinkReader {
  private readonly tables = new Map<string, ISqliteLinkTable>();
  private readonly digests: ISqliteLinkTableDigest[] = [];
  private readonly names: ReadonlySet<string>;

  constructor(
    readonly store: SqliteLinkStore,
    private readonly db: Database.Database,
  ) {
    const rows = readOnlyStatement(
      db,
      "SELECT name FROM main.sqlite_schema WHERE type = 'table'",
    ).all() as { name: string }[];
    this.names = new Set(rows.map((row) => row.name));
  }

  get handle(): Database.Database {
    return this.db;
  }

  /**
   * The handle as an owner's reader sees it: only `prepare` exists, and
   * every statement it prepares still passes `readOnlyStatement`, so an
   * owner read can never write through the inventory.
   */
  ownerReadHandle(): Database.Database {
    const db = this.db;
    return {
      prepare: (sql: string) => readOnlyStatement(db, sql),
    } as unknown as Database.Database;
  }

  has(name: string): boolean {
    return this.names.has(name);
  }

  /** Every row of a table, read once. A missing table reads as empty. */
  table(name: string): ISqliteLinkTable {
    const cached = this.tables.get(name);
    if (cached) return cached;
    const table = this.names.has(name)
      ? this.readTable(name)
      : { store: this.store, name, present: false, rows: [] };
    this.tables.set(name, table);
    return table;
  }

  digestsRead(): readonly ISqliteLinkTableDigest[] {
    return this.digests;
  }

  absentTables(): string[] {
    return [...this.tables.values()]
      .filter((table) => !table.present)
      .map((table) => table.name);
  }

  private readTable(name: string): ISqliteLinkTable {
    const columns = (
      readOnlyStatement(
        this.db,
        `PRAGMA main.table_xinfo(${quoteIdent(name)})`,
      ).all() as IColumnRow[]
    ).filter((column) => column.hidden === 0);
    const names = columns.map((column) => column.name);
    const declared = columns
      .filter((column) => column.pk > 0)
      .sort((a, b) => a.pk - b.pk)
      .map((column) => quoteIdent(column.name));
    // Every table this inventory reads is a rowid table without a column
    // named rowid, so the owner's first alias choice is always `rowid`.
    const keys = declared.length > 0 ? declared : ['rowid'];
    const statement = readOnlyStatement(
      this.db,
      `SELECT ${[...keys, ...names.map(quoteIdent)].join(', ')} FROM main.${quoteIdent(name)}`,
    )
      .raw(true)
      .safeIntegers(true);
    const rows: ISqliteLinkRow[] = [];
    const rowHashes: string[] = [];
    for (const raw of statement.iterate() as IterableIterator<unknown[]>) {
      const values = raw.slice(keys.length);
      const rowHash = sha256Hex(encodeSqliteTuple(values));
      rowHashes.push(rowHash);
      const cells: Record<string, SqliteCell> = {};
      names.forEach((column, index) => {
        cells[column] = toCell(values[index]);
      });
      rows.push({
        ref: {
          store: this.store,
          table: name,
          key: encodeSqliteTuple(raw.slice(0, keys.length)),
          rowHash,
        },
        cells,
      });
    }
    this.digests.push({
      store: this.store,
      table: name,
      rowCount: rows.length,
      contentHash: hashSortedLines(JSON.stringify(names), rowHashes),
    });
    return { store: this.store, name, present: true, rows };
  }
}

export function text(cell: SqliteCell | undefined): string | null {
  return typeof cell === 'string' ? cell : null;
}

export function integer(cell: SqliteCell | undefined): number | null {
  return typeof cell === 'number' && Number.isInteger(cell) ? cell : null;
}

export function textSha256(cell: SqliteCell | undefined): string {
  return sha256Hex(typeof cell === 'string' ? cell : encodeSqliteTuple([cell]));
}
