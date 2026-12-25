/**
 * Row-level difference of one table between two handles, keyed exactly as
 * the SQLite inventory keys it. Cells keep their storage class through the
 * inventory's own encoding, so a changed type or byte is a changed row.
 */
import type Database from 'better-sqlite3';

import type { ISqliteTableInventory } from '../sqlite';

import { encodeSqliteTuple, quoteIdent } from '../sqlite/sqliteCanonical';

const ROWID_ALIASES = new Set(['rowid', 'oid', '_rowid_']);

export interface ITableRow {
  readonly key: string;
  readonly encoded: string;
  /** Column name to raw value; integers are BigInt. */
  readonly cells: ReadonlyMap<string, unknown>;
}

export interface ITableDiff {
  readonly table: string;
  readonly before: ReadonlyMap<string, ITableRow>;
  readonly after: ReadonlyMap<string, ITableRow>;
  readonly removed: readonly string[];
  readonly changed: readonly string[];
  readonly added: readonly string[];
}

function quote(name: string, columns: readonly string[]): string {
  return ROWID_ALIASES.has(name) && !columns.includes(name)
    ? name
    : quoteIdent(name);
}

function readKeyedRows(
  db: Database.Database,
  table: ISqliteTableInventory | undefined,
): Map<string, ITableRow> {
  const rows = new Map<string, ITableRow>();
  if (!table || table.virtual) return rows;
  const { columns, keyColumns } = table;
  const select = [...keyColumns, ...columns]
    .map((name) => quote(name, columns))
    .join(', ');
  const statement = db
    .prepare(`SELECT ${select} FROM main.${quote(table.name, [])}`)
    .raw(true)
    .safeIntegers(true);
  for (const raw of statement.iterate() as IterableIterator<unknown[]>) {
    const key = encodeSqliteTuple(raw.slice(0, keyColumns.length));
    const values = raw.slice(keyColumns.length);
    rows.set(key, {
      key,
      encoded: encodeSqliteTuple(values),
      cells: new Map(columns.map((name, index) => [name, values[index]])),
    });
  }
  return rows;
}

export function diffTable(
  name: string,
  before: Database.Database,
  beforeTable: ISqliteTableInventory | undefined,
  after: Database.Database,
  afterTable: ISqliteTableInventory | undefined,
): ITableDiff {
  const beforeRows = readKeyedRows(before, beforeTable);
  const afterRows = readKeyedRows(after, afterTable);
  const removed: string[] = [];
  const changed: string[] = [];
  const added: string[] = [];
  for (const [key, row] of beforeRows) {
    const next = afterRows.get(key);
    if (!next) removed.push(key);
    else if (next.encoded !== row.encoded) changed.push(key);
  }
  for (const key of afterRows.keys()) if (!beforeRows.has(key)) added.push(key);
  return {
    table: name,
    before: beforeRows,
    after: afterRows,
    removed: removed.sort(),
    changed: changed.sort(),
    added: added.sort(),
  };
}

/** Text cell, or undefined when the stored class is not text. */
export function textCell(
  row: ITableRow | undefined,
  column: string,
): string | undefined {
  const value = row?.cells.get(column);
  return typeof value === 'string' ? value : undefined;
}

/** Integer cell as a safe number, or undefined for any other class. */
export function integerCell(
  row: ITableRow | undefined,
  column: string,
): number | undefined {
  const value = row?.cells.get(column);
  if (typeof value !== 'bigint') return undefined;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : undefined;
}

/** Keys of the added rows whose text cells hold these values. */
export function addedWhere(
  table: ITableDiff | undefined,
  cells: Readonly<Record<string, string>>,
): string[] {
  return (table?.added ?? []).filter((key) =>
    Object.entries(cells).every(
      ([column, value]) => textCell(table?.after.get(key), column) === value,
    ),
  );
}
