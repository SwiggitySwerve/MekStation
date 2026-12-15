/**
 * Exact comparison of a snapshot with what a staged copy actually holds.
 * The copy is read back through the same capture path, so the comparison
 * covers keys, values, schemas, versions and counts in one proof.
 * @spec openspec/specs/campaign-persistence/spec.md
 */

import { snapshotProof } from './browserSnapshotProofs';
import {
  BrowserRefusalCode,
  type BrowserRecordCategory,
  type IBrowserRefusal,
  type IBrowserStoreHandles,
  type IBrowserStoreSnapshot,
  type ICapturedDatabase,
  type IDatabaseSpec,
} from './browserStoreTypes';
import { captureBrowserStores } from './captureBrowserStores';

export enum ReconciliationDifferenceKind {
  Missing = 'missing',
  Extra = 'extra',
  Changed = 'changed',
  Schema = 'schema',
  Version = 'version',
  Presence = 'presence',
}

export interface IReconciliationDifference {
  readonly kind: ReconciliationDifferenceKind;
  readonly location: string;
  readonly key?: string;
}

export interface ILocationCount {
  readonly location: string;
  readonly category: BrowserRecordCategory;
  readonly count: number;
}

export interface IReconciliationReport {
  readonly exact: boolean;
  readonly expectedProof: string;
  readonly actualProof: string | null;
  readonly differences: readonly IReconciliationDifference[];
  readonly refusals: readonly IBrowserRefusal[];
  readonly expectedCounts: readonly ILocationCount[];
  readonly actualCounts: readonly ILocationCount[];
}

/** Record counts per localStorage category and per database store. */
export function countSnapshotRecords(
  snapshot: IBrowserStoreSnapshot,
): readonly ILocationCount[] {
  const local = new Map<BrowserRecordCategory, number>();
  for (const entry of snapshot.localStorage.entries) {
    local.set(entry.category, (local.get(entry.category) ?? 0) + 1);
  }
  return [
    ...[...local.entries()]
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([category, count]) => ({
        location: `localStorage:${category}`,
        category,
        count,
      })),
    ...snapshot.databases.flatMap((db) =>
      db.stores.map((store) => ({
        location: `${db.name}/${store.name}`,
        category: store.category,
        count: store.records.length,
      })),
    ),
  ];
}

function diffKeyed(
  location: string,
  expected: readonly { key: string; proof: string }[],
  actual: readonly { key: string; proof: string }[],
  out: IReconciliationDifference[],
): void {
  const actualByKey = new Map(actual.map((item) => [item.key, item.proof]));
  const expectedKeys = new Set(expected.map((item) => item.key));
  for (const item of expected) {
    const proof = actualByKey.get(item.key);
    if (proof === undefined) {
      out.push({
        kind: ReconciliationDifferenceKind.Missing,
        location,
        key: item.key,
      });
    } else if (proof !== item.proof) {
      out.push({
        kind: ReconciliationDifferenceKind.Changed,
        location,
        key: item.key,
      });
    }
  }
  for (const item of actual) {
    if (!expectedKeys.has(item.key)) {
      out.push({
        kind: ReconciliationDifferenceKind.Extra,
        location,
        key: item.key,
      });
    }
  }
}

function diffDatabase(
  expected: ICapturedDatabase,
  actual: ICapturedDatabase | undefined,
  out: IReconciliationDifference[],
): void {
  const location = expected.name;
  if (!actual || actual.present !== expected.present) {
    out.push({ kind: ReconciliationDifferenceKind.Presence, location });
    return;
  }
  if (actual.version !== expected.version) {
    out.push({ kind: ReconciliationDifferenceKind.Version, location });
  }
  const actualStores = new Map(
    actual.stores.map((store) => [store.name, store]),
  );
  for (const store of expected.stores) {
    const storeLocation = `${location}/${store.name}`;
    const other = actualStores.get(store.name);
    if (!other) {
      out.push({
        kind: ReconciliationDifferenceKind.Schema,
        location: storeLocation,
      });
      continue;
    }
    const shape = (s: typeof store) =>
      JSON.stringify([s.keyPath, s.autoIncrement, s.indexes]);
    if (shape(store) !== shape(other)) {
      out.push({
        kind: ReconciliationDifferenceKind.Schema,
        location: storeLocation,
      });
    }
    diffKeyed(storeLocation, store.records, other.records, out);
  }
  for (const name of actualStores.keys()) {
    if (!expected.stores.some((store) => store.name === name)) {
      out.push({
        kind: ReconciliationDifferenceKind.Schema,
        location: `${location}/${name}`,
      });
    }
  }
}

/** Pure comparison of two snapshots. */
export function compareBrowserSnapshots(
  expected: IBrowserStoreSnapshot,
  actual: IBrowserStoreSnapshot,
): readonly IReconciliationDifference[] {
  const out: IReconciliationDifference[] = [];
  if (expected.localStorage.present !== actual.localStorage.present) {
    out.push({
      kind: ReconciliationDifferenceKind.Presence,
      location: 'localStorage',
    });
  }
  diffKeyed(
    'localStorage',
    expected.localStorage.entries,
    actual.localStorage.entries,
    out,
  );
  for (const db of expected.databases) {
    diffDatabase(
      db,
      actual.databases.find((other) => other.name === db.name),
      out,
    );
  }
  return out;
}

/** Specs that accept exactly what the snapshot recorded. */
export function specsFromSnapshot(
  snapshot: IBrowserStoreSnapshot,
): readonly IDatabaseSpec[] {
  return snapshot.databases.map((db) => ({
    name: db.name,
    maxVersion: db.version ?? 0,
    stores: Object.fromEntries(
      db.stores.map((store) => [store.name, store.category]),
    ),
  }));
}

/**
 * Reads the copy named by `databaseNames` (source name -> copy name) and
 * compares it with the snapshot. Every database the snapshot holds must be
 * mapped; an unmapped one is refused, never read under its source name.
 */
export async function reconcileBrowserStores(
  snapshot: IBrowserStoreSnapshot,
  target: IBrowserStoreHandles,
  databaseNames: Readonly<Record<string, string>>,
): Promise<IReconciliationReport> {
  const expectedCounts = countSnapshotRecords(snapshot);
  const unmapped = snapshot.databases.filter(
    (db) => db.present && !databaseNames[db.name],
  );
  const notExact = (refusals: readonly IBrowserRefusal[]) => ({
    exact: false,
    expectedProof: snapshot.proof,
    actualProof: null,
    differences: [],
    refusals,
    expectedCounts,
    actualCounts: [],
  });
  if (unmapped.length > 0) {
    return notExact(
      unmapped.map((db) => ({
        code: BrowserRefusalCode.TargetIsSource,
        location: db.name,
        detail: 'No copy name was given for this database',
      })),
    );
  }
  const specs = specsFromSnapshot(snapshot).filter(
    (spec) => databaseNames[spec.name],
  );
  const captured = await captureBrowserStores(
    snapshot.localStorage.present
      ? target
      : { localStorage: null, indexedDB: target.indexedDB },
    { databases: specs, databaseNames },
  );
  if (!captured.ok) return notExact(captured.refusals);
  const actual: IBrowserStoreSnapshot = {
    ...captured.snapshot,
    databases: snapshot.databases.map(
      (db) =>
        captured.snapshot.databases.find((other) => other.name === db.name) ??
        db,
    ),
  };
  const differences = compareBrowserSnapshots(snapshot, actual);
  const actualProof = snapshotProof(actual.localStorage, actual.databases);
  return {
    exact: differences.length === 0 && actualProof === snapshot.proof,
    expectedProof: snapshot.proof,
    actualProof,
    differences,
    refusals: [],
    expectedCounts,
    actualCounts: countSnapshotRecords(actual),
  };
}
