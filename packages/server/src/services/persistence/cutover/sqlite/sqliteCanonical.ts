/**
 * Canonical cell encoding and hashing for SQLite inventories.
 *
 * Each cell keeps its storage class: `n` null, `i:` integer (read as
 * BigInt so 64-bit values stay exact), `r:` real, `s:` text and `b:` blob
 * as lowercase hex. A row is the JSON array of its encoded cells.
 */
import { Buffer } from 'node:buffer';
import { createHash } from 'node:crypto';

export function sha256Hex(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

export function encodeSqliteValue(value: unknown): string {
  if (value === null || value === undefined) return 'n';
  if (typeof value === 'bigint') return `i:${value.toString()}`;
  if (typeof value === 'number') {
    return `r:${Object.is(value, -0) ? '-0' : value.toString()}`;
  }
  if (typeof value === 'string') return `s:${value}`;
  if (ArrayBuffer.isView(value)) {
    return `b:${Buffer.from(value.buffer, value.byteOffset, value.byteLength).toString('hex')}`;
  }
  throw new TypeError(`Unsupported SQLite value of type ${typeof value}`);
}

export function encodeSqliteTuple(values: readonly unknown[]): string {
  return JSON.stringify(values.map(encodeSqliteValue));
}

/** Order-independent digest: hash a header plus the sorted lines. */
export function hashSortedLines(header: string, lines: string[]): string {
  lines.sort();
  const hash = createHash('sha256');
  hash.update(header);
  for (const line of lines) {
    hash.update('\n');
    hash.update(line);
  }
  return hash.digest('hex');
}

/** Code-unit order, the same on every machine and locale. */
export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** JSON with object keys sorted at every depth. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(value, (_key, inner: unknown) => {
    if (inner && typeof inner === 'object' && !Array.isArray(inner)) {
      return Object.fromEntries(
        Object.entries(inner as Record<string, unknown>).sort(([a], [b]) =>
          compareText(a, b),
        ),
      );
    }
    return inner;
  });
}

/** A table or column name as a quoted SQL identifier. */
export function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}
