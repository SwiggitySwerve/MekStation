import {
  decodeStructuredValue,
  readBrowserInventorySource,
  type IBrowserInventory,
  type IBrowserInventoryItem,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';

/**
 * Shared state for one reconciliation run: the verified inputs, the
 * blocker list and read access to browser values by their snapshot source.
 * Values are read only to hash or compare them; none is copied out.
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import type {
  IBattleIdentity,
  ISqliteLinkInventory,
  ISqliteRecordRef,
} from '../links';
import type {
  ISqliteLinkRow,
  SqliteLinkReader,
} from '../links/sqliteLinkReader';
import type {
  IBrowserRecordRef,
  IReconcileBlocker,
  ReconcileBlockerCode,
} from './reconcileTypes';

import {
  type FileHistoryRecord,
  FileRecordKind,
  type IFileHistoryReport,
} from '../files';

export interface IJoinContext {
  readonly snapshot: IBrowserStoreSnapshot;
  readonly inventory: IBrowserInventory;
  readonly sqlite: ISqliteLinkInventory;
  /** Null when the handle does not hold the inventory's rows. */
  readonly reader: SqliteLinkReader | null;
  /** Null when no clean file report was supplied. */
  readonly files: IFileHistoryReport | null;
  readonly blockers: IReconcileBlocker[];
}

export interface IBlockerRefs {
  readonly browser?: readonly IBrowserRecordRef[];
  readonly sqlite?: readonly ISqliteRecordRef[];
  readonly files?: readonly string[];
}

export function block(
  ctx: Pick<IJoinContext, 'blockers'>,
  code: ReconcileBlockerCode,
  id: string | null,
  refs: IBlockerRefs,
  detail: string,
): void {
  ctx.blockers.push({
    code,
    id,
    browser: refs.browser ?? [],
    sqlite: refs.sqlite ?? [],
    files: refs.files ?? [],
    detail,
  });
}

export function browserRef(item: IBrowserInventoryItem): IBrowserRecordRef {
  return {
    location: item.source.location,
    key: item.source.key,
    path: item.source.path,
    proof: item.source.proof,
  };
}

const SEGMENT = /\.([^.[\]]+)|\[(\d+)\]/g;

function walk(value: unknown, path: string): unknown {
  if (!path.startsWith('$')) return undefined;
  let current = value;
  for (const match of path.slice(1).matchAll(SEGMENT)) {
    if (current === null || typeof current !== 'object') return undefined;
    const key = match[1] ?? Number(match[2]);
    if (!Object.hasOwn(current, key)) return undefined;
    current = (current as Record<string | number, unknown>)[key];
  }
  return current;
}

/**
 * The value an item names: its captured record, decoded, then followed
 * along the item's path plus `suffix`. A `=>` step parses the string
 * reached so far, as a lifecycle slot holds its value as text. Undefined
 * when unreadable.
 */
export function readItemValue(
  snapshot: IBrowserStoreSnapshot,
  item: IBrowserInventoryItem,
  suffix = '',
): unknown {
  const text = readBrowserInventorySource(snapshot, item.source);
  if (text === null) return undefined;
  try {
    let value: unknown =
      item.source.location === 'localStorage'
        ? JSON.parse(text)
        : decodeStructuredValue(text);
    const steps = `${item.source.path}${suffix}`.split('=>');
    value = walk(value, steps[0]);
    for (const step of steps.slice(1)) {
      if (typeof value !== 'string') return undefined;
      value = walk(JSON.parse(value), step);
    }
    return value;
  } catch {
    return undefined;
  }
}

/** The row behind a ref, read through the verified handle. */
export function rowFor(
  ctx: IJoinContext,
  ref: ISqliteRecordRef,
): ISqliteLinkRow | null {
  if (!ctx.reader) return null;
  return (
    ctx.reader
      .table(ref.table)
      .rows.find(
        (row) => row.ref.key === ref.key && row.ref.rowHash === ref.rowHash,
      ) ?? null
  );
}

/** Accepted file histories, by the match id their stream names. */
export function fileStreams(
  ctx: IJoinContext,
  matchId: string,
): Extract<
  FileHistoryRecord,
  { kind: FileRecordKind.ReplayLog | FileRecordKind.SimulationSnapshot }
>[] {
  if (!ctx.files) return [];
  return ctx.files.records.flatMap((record) =>
    (record.kind === FileRecordKind.ReplayLog ||
      record.kind === FileRecordKind.SimulationSnapshot) &&
    record.stream?.matchId === matchId
      ? [record]
      : [],
  );
}

export function sqliteBattle(
  ctx: IJoinContext,
  matchId: string,
): IBattleIdentity | undefined {
  return ctx.sqlite.battles.find((battle) => battle.matchId === matchId);
}

export const compareText = (a: string, b: string): number =>
  a < b ? -1 : a > b ? 1 : 0;
