/**
 * Shared state for one delivery verification: read-only readers on the
 * copies, the owner link inventory for the same handles, and the issue
 * list. Readers prepare only statements SQLite reports as read-only.
 * @spec openspec/specs/campaign-replication/spec.md
 */
import type { ISqliteLinkInventory, ISqliteRecordRef } from '../links';
import type { IBrowserRecordRef } from '../reconcile';

import {
  integer,
  type ISqliteLinkRow,
  type SqliteLinkReader,
  text,
} from '../links/sqliteLinkReader';
import {
  type DeliveryIssueCode,
  type IDeliveryIssue,
  severityOf,
} from './deliveryTypes';

export interface IDeliveryContext {
  readonly campaign: SqliteLinkReader | null;
  readonly matches: SqliteLinkReader | null;
  /** `inventorySqliteLinks` over the same handles, or null with neither. */
  readonly links: ISqliteLinkInventory | null;
  readonly issues: IDeliveryIssue[];
}

export function report(
  ctx: Pick<IDeliveryContext, 'issues'>,
  code: DeliveryIssueCode,
  id: string | null,
  refs: {
    readonly sqlite?: readonly ISqliteRecordRef[];
    readonly browser?: readonly IBrowserRecordRef[];
  },
  detail: string,
): void {
  ctx.issues.push({
    code,
    severity: severityOf(code),
    id,
    sqlite: refs.sqlite ?? [],
    browser: refs.browser ?? [],
    detail,
  });
}

export const rowsOf = (
  reader: SqliteLinkReader | null,
  table: string,
): readonly ISqliteLinkRow[] => reader?.table(table).rows ?? [];

/** Groups rows by a text column; rows without it are skipped. */
export function groupBy(
  rows: readonly ISqliteLinkRow[],
  column: string,
): Map<string, ISqliteLinkRow[]> {
  const groups = new Map<string, ISqliteLinkRow[]>();
  for (const row of rows) {
    const key = text(row.cells[column]);
    if (key === null) continue;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }
  return groups;
}

export const int = (row: ISqliteLinkRow, column: string): number | null =>
  integer(row.cells[column]);

export const str = (row: ISqliteLinkRow, column: string): string | null =>
  text(row.cells[column]);

export function compareText(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}
