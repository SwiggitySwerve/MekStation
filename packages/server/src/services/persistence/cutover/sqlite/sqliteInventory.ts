/**
 * Read-only inventory of one SQLite database: integrity, schema, per-table
 * row counts, content and key hashes, and declared foreign-key edges.
 * Every table is included, so tables this build does not know survive the
 * comparison. Row hashes are sorted, so physical order never matters.
 *
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import type Database from 'better-sqlite3';

import type {
  ISqliteDatabaseInventory,
  ISqliteEdgeInventory,
  ISqliteSchemaEntry,
  ISqliteTableInventory,
  SqliteTableKeys,
} from '@/services/persistence/cutover/sqlite/sqliteCopy.types';

import { itemAt } from '@/utils/indexed';

import {
  canonicalJson,
  encodeSqliteTuple,
  encodeSqliteValue,
  hashSortedLines,
  sha256Hex,
} from './sqliteCanonical';

interface ITableListRow {
  readonly schema: string;
  readonly name: string;
  readonly type: string;
  readonly wr: number;
}

interface IColumnRow {
  readonly name: string;
  readonly pk: number;
  readonly hidden: number;
}

interface IForeignKeyRow {
  readonly id: number;
  readonly seq: number;
  readonly table: string;
  readonly from: string;
  readonly to: string | null;
}

const INTERNAL_SCHEMA_TABLES = new Set(['sqlite_schema', 'sqlite_temp_schema']);
const ROWID_ALIASES = ['rowid', 'oid', '_rowid_'];

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function iterateRaw(
  db: Database.Database,
  sql: string,
): IterableIterator<unknown[]> {
  return db
    .prepare(sql)
    .raw(true)
    .safeIntegers(true)
    .iterate() as IterableIterator<unknown[]>;
}

function readSchema(db: Database.Database): ISqliteSchemaEntry[] {
  const rows = db
    .prepare(
      'SELECT type, name, tbl_name AS tableName, sql FROM main.sqlite_schema',
    )
    .all() as ISqliteSchemaEntry[];
  return rows
    .map((row) => ({ ...row }))
    .sort((a, b) =>
      a.type === b.type
        ? a.name < b.name
          ? -1
          : a.name > b.name
            ? 1
            : 0
        : a.type < b.type
          ? -1
          : 1,
    );
}

function keyColumnsFor(
  columns: readonly IColumnRow[],
  withoutRowid: boolean,
): string[] {
  const declared = columns
    .filter((column) => column.pk > 0)
    .sort((a, b) => a.pk - b.pk)
    .map((column) => column.name);
  if (declared.length > 0 || withoutRowid) return declared;
  const names = new Set(columns.map((column) => column.name.toLowerCase()));
  const alias = ROWID_ALIASES.find((candidate) => !names.has(candidate));
  if (!alias) {
    throw new Error('Table shadows every rowid alias; it cannot be keyed');
  }
  return [alias];
}

function keyExpression(keyColumns: readonly string[]): string {
  return keyColumns
    .map((name) => (ROWID_ALIASES.includes(name) ? name : quoteIdent(name)))
    .join(', ');
}

function inventoryTable(
  db: Database.Database,
  entry: ITableListRow,
): { table: ISqliteTableInventory; keys: string[] } {
  const allColumns = db
    .prepare(`PRAGMA main.table_xinfo(${quoteIdent(entry.name)})`)
    .all() as IColumnRow[];
  const columns = allColumns.filter((column) => column.hidden === 0);
  const names = columns.map((column) => column.name);
  if (entry.type === 'virtual') {
    return {
      table: {
        name: entry.name,
        virtual: true,
        columns: names,
        keyColumns: [],
        rowCount: 0,
        contentHash: sha256Hex(''),
        keyHash: sha256Hex(''),
      },
      keys: [],
    };
  }
  const keyColumns = keyColumnsFor(columns, entry.wr === 1);
  const keyIndexes = keyColumns.map((column) => names.indexOf(column));
  const keysInRow = names.length > 0 && keyIndexes.every((index) => index >= 0);
  const rowLines: string[] = [];
  const keyLines: string[] = [];
  if (keysInRow) {
    const selectList = names.map((name) => quoteIdent(name)).join(', ');
    const columnCount = names.length;
    const keyWidth = keyIndexes.length;
    for (const row of iterateRaw(
      db,
      `SELECT ${selectList} FROM main.${quoteIdent(entry.name)}`,
    )) {
      const encoded = new Array<string>(columnCount);
      for (let i = 0; i < columnCount; i += 1) {
        encoded[i] = encodeSqliteValue(row[i]);
      }
      const keyValues = new Array<string>(keyWidth);
      for (let i = 0; i < keyWidth; i += 1) {
        keyValues[i] = itemAt(encoded, itemAt(keyIndexes, i));
      }
      keyLines.push(JSON.stringify(keyValues));
      rowLines.push(sha256Hex(JSON.stringify(encoded)));
    }
  } else {
    const keyWidth = keyColumns.length;
    const selectList = [
      keyExpression(keyColumns),
      ...names.map((name) => quoteIdent(name)),
    ]
      .filter((part) => part.length > 0)
      .join(', ');
    for (const row of iterateRaw(
      db,
      `SELECT ${selectList} FROM main.${quoteIdent(entry.name)}`,
    )) {
      keyLines.push(encodeSqliteTuple(row.slice(0, keyWidth)));
      rowLines.push(sha256Hex(encodeSqliteTuple(row.slice(keyWidth))));
    }
  }
  const header = JSON.stringify(names);
  const keyHash = hashSortedLines(JSON.stringify(keyColumns), keyLines);
  return {
    table: {
      name: entry.name,
      virtual: false,
      columns: names,
      keyColumns,
      rowCount: rowLines.length,
      contentHash: hashSortedLines(header, rowLines),
      keyHash,
    },
    keys: keyLines,
  };
}

function inventoryEdges(
  db: Database.Database,
  tables: readonly ISqliteTableInventory[],
): ISqliteEdgeInventory[] {
  const dangling = new Map<string, number>();
  for (const row of db.prepare('PRAGMA main.foreign_key_check').all() as Array<{
    table: string;
    fkid: number;
  }>) {
    const key = `${row.table}\u0000${row.fkid}`;
    dangling.set(key, (dangling.get(key) ?? 0) + 1);
  }
  const edges: ISqliteEdgeInventory[] = [];
  for (const table of tables) {
    if (table.virtual) continue;
    const rows = db
      .prepare(`PRAGMA main.foreign_key_list(${quoteIdent(table.name)})`)
      .all() as IForeignKeyRow[];
    const byId = new Map<number, IForeignKeyRow[]>();
    for (const row of rows) {
      const existing = byId.get(row.id);
      if (existing) existing.push(row);
      else byId.set(row.id, [row]);
    }
    const tableColumns = new Set(table.columns);
    for (const [id, parts] of [...byId].sort(([a], [b]) => a - b)) {
      parts.sort((a, b) => a.seq - b.seq);
      const fromColumns = parts.map((part) => part.from);
      const lines: string[] = [];
      if (
        table.rowCount > 0 ||
        fromColumns.some((column) => !tableColumns.has(column))
      ) {
        const keyWidth = table.keyColumns.length;
        const notNull = fromColumns
          .map((name) => `${quoteIdent(name)} IS NOT NULL`)
          .join(' AND ');
        const selectList = [
          keyExpression(table.keyColumns),
          ...fromColumns.map((name) => quoteIdent(name)),
        ]
          .filter((part) => part.length > 0)
          .join(', ');
        for (const row of iterateRaw(
          db,
          `SELECT ${selectList} FROM main.${quoteIdent(table.name)} WHERE ${notNull}`,
        )) {
          lines.push(
            JSON.stringify([
              encodeSqliteTuple(row.slice(0, keyWidth)),
              encodeSqliteTuple(row.slice(keyWidth)),
            ]),
          );
        }
      }
      const toColumns = parts.map((part) => part.to);
      edges.push({
        fromTable: table.name,
        foreignKeyId: id,
        toTable: itemAt(parts, 0).table,
        fromColumns,
        toColumns,
        edgeCount: lines.length,
        edgeHash: hashSortedLines(
          JSON.stringify([itemAt(parts, 0).table, fromColumns, toColumns]),
          lines,
        ),
        danglingCount: dangling.get(`${table.name}\u0000${id}`) ?? 0,
      });
    }
  }
  return edges;
}

/**
 * Inventories the `main` schema of an open handle without writing to it.
 * Open the handle read-only where possible.
 */
export function inventorySqliteDatabase(db: Database.Database): {
  readonly inventory: ISqliteDatabaseInventory;
  readonly keys: SqliteTableKeys;
} {
  const integrity = (
    db.prepare('PRAGMA main.integrity_check').all() as Array<{
      integrity_check: string;
    }>
  ).map((row) => row.integrity_check);
  const userVersion = Number(
    db.pragma('main.user_version', { simple: true }) as number,
  );
  const schema = readSchema(db);
  const schemaHash = sha256Hex(canonicalJson(schema));
  const tableList = (
    db.prepare('PRAGMA main.table_list').all() as ITableListRow[]
  )
    .filter(
      (row) =>
        row.schema === 'main' &&
        row.type !== 'view' &&
        !INTERNAL_SCHEMA_TABLES.has(row.name),
    )
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const tables: ISqliteTableInventory[] = [];
  const keys: Record<string, readonly string[]> = {};
  for (const entry of tableList) {
    const result = inventoryTable(db, entry);
    tables.push(result.table);
    keys[entry.name] = result.keys;
  }
  const edges = inventoryEdges(db, tables);
  const foreignKeyViolations = edges.reduce(
    (sum, edge) => sum + edge.danglingCount,
    0,
  );
  const contentHash = sha256Hex(
    canonicalJson({
      schemaHash,
      userVersion,
      tables: tables.map((t) => [t.name, t.rowCount, t.contentHash, t.keyHash]),
      edges: edges.map((e) => [
        e.fromTable,
        e.foreignKeyId,
        e.edgeCount,
        e.edgeHash,
        e.danglingCount,
      ]),
    }),
  );
  return {
    inventory: {
      integrity,
      userVersion,
      schemaHash,
      schema,
      tables,
      edges,
      foreignKeyViolations,
      contentHash,
    },
    keys,
  };
}

const TABLE_FIELDS = [
  'virtual',
  'columns',
  'keyColumns',
  'rowCount',
  'contentHash',
  'keyHash',
] as const;
const EDGE_FIELDS = [
  'toTable',
  'fromColumns',
  'toColumns',
  'edgeCount',
  'edgeHash',
  'danglingCount',
] as const;

function compareNamed<T>(
  kind: string,
  expected: ReadonlyMap<string, T>,
  actual: ReadonlyMap<string, T>,
  fields: readonly (keyof T)[],
): string[] {
  const out: string[] = [];
  for (const [name, want] of expected) {
    const got = actual.get(name);
    if (!got) {
      out.push(`${kind} ${name}: missing`);
      continue;
    }
    for (const field of fields) {
      if (canonicalJson(want[field]) !== canonicalJson(got[field])) {
        out.push(`${kind} ${name}: ${String(field)} differs`);
      }
    }
  }
  for (const name of actual.keys()) {
    if (!expected.has(name)) out.push(`${kind} ${name}: unexpected`);
  }
  return out;
}

/** Lists every difference; an empty list means the inventories agree. */
export function compareSqliteInventories(
  expected: ISqliteDatabaseInventory,
  actual: ISqliteDatabaseInventory,
): string[] {
  const out: string[] = [];
  if (canonicalJson(actual.integrity) !== canonicalJson(['ok'])) {
    out.push(`integrity_check: ${actual.integrity.join('; ')}`);
  }
  if (expected.userVersion !== actual.userVersion) {
    out.push('userVersion differs');
  }
  if (expected.schemaHash !== actual.schemaHash) out.push('schemaHash differs');
  out.push(
    ...compareNamed(
      'table',
      new Map(expected.tables.map((t) => [t.name, t])),
      new Map(actual.tables.map((t) => [t.name, t])),
      TABLE_FIELDS,
    ),
    ...compareNamed(
      'edge',
      new Map(
        expected.edges.map((e) => [`${e.fromTable}#${e.foreignKeyId}`, e]),
      ),
      new Map(actual.edges.map((e) => [`${e.fromTable}#${e.foreignKeyId}`, e])),
      EDGE_FIELDS,
    ),
  );
  if (out.length === 0 && expected.contentHash !== actual.contentHash) {
    out.push('contentHash differs');
  }
  return out;
}
