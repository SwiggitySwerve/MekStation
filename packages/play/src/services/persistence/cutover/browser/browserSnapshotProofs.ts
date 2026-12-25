/**
 * Content proofs for a browser snapshot. Every proof is SHA-256 over exact
 * captured strings, so any changed byte, key, schema field or record count
 * changes the store, database and snapshot proofs. `capturedAt` is excluded,
 * so two captures of identical content carry the same proof.
 */

import { sha256Pieces, sha256Sync } from '@/utils/events/hashUtils';

import {
  BROWSER_SNAPSHOT_FORMAT,
  BROWSER_SNAPSHOT_FORMAT_VERSION,
  BrowserRefusalCode,
  type IBrowserRefusal,
  type IBrowserStoreSnapshot,
  type ICapturedDatabase,
  type ICapturedLocalStorage,
  type ICapturedRecord,
  type ICapturedStore,
  type ILocalStorageEntry,
} from './browserStoreTypes';

export function valueProof(value: string): string {
  return sha256Sync(value);
}

export function localStorageProof(
  present: boolean,
  entries: readonly Pick<ILocalStorageEntry, 'key' | 'proof'>[],
): string {
  return sha256Sync(
    JSON.stringify([present, entries.map((entry) => [entry.key, entry.proof])]),
  );
}

/** The proof of a store whose records come one by one and are not kept. */
export function startStoreProof(
  store: Omit<ICapturedStore, 'records' | 'proof'>,
): { add(record: ICapturedRecord): void; finish(): string } {
  const hash = sha256Pieces();
  const empty = JSON.stringify([
    store.name,
    store.keyPath,
    store.autoIncrement,
    store.indexes.map((index) => [
      index.name,
      index.keyPath,
      index.unique,
      index.multiEntry,
    ]),
    [],
  ]);
  hash.update(empty.slice(0, -']]'.length));
  let separator = '';
  return {
    add: (record) => {
      hash.update(separator + JSON.stringify([record.key, record.proof]));
      separator = ',';
    },
    finish: () => {
      hash.update(']]');
      return hash.hex();
    },
  };
}

function storeProof(store: ICapturedStore): string {
  const proof = startStoreProof(store);
  store.records.forEach(proof.add);
  return proof.finish();
}

export function databaseProof(db: Omit<ICapturedDatabase, 'proof'>): string {
  return sha256Sync(
    JSON.stringify([
      db.name,
      db.present,
      db.version,
      db.stores.map((store) => store.proof),
    ]),
  );
}

export function snapshotProof(
  localStorage: ICapturedLocalStorage,
  databases: readonly ICapturedDatabase[],
): string {
  return sha256Sync(
    JSON.stringify([localStorage.proof, databases.map((db) => db.proof)]),
  );
}

export function localStorageMismatches({
  present,
  entries,
  proof,
}: ICapturedLocalStorage): string[] {
  const mismatches = entries
    .filter((entry) => valueProof(entry.value) !== entry.proof)
    .map((entry) => `localStorage:${entry.key}`);
  if (localStorageProof(present, entries) !== proof) {
    mismatches.push('localStorage');
  }
  return mismatches;
}

/** Recomputes every proof; returns the locations whose proof disagrees. */
function findProofMismatches(
  snapshot: IBrowserStoreSnapshot,
): readonly string[] {
  const mismatches = localStorageMismatches(snapshot.localStorage);
  for (const db of snapshot.databases) {
    for (const store of db.stores) {
      for (const record of store.records) {
        if (valueProof(record.value) !== record.proof) {
          mismatches.push(`${db.name}/${store.name}:${record.key}`);
        }
      }
      if (storeProof(store) !== store.proof) {
        mismatches.push(`${db.name}/${store.name}`);
      }
    }
    if (databaseProof(db) !== db.proof) mismatches.push(db.name);
  }
  if (
    snapshotProof(snapshot.localStorage, snapshot.databases) !== snapshot.proof
  ) {
    mismatches.push('snapshot');
  }
  return mismatches;
}

/** Why a snapshot may not be used: unknown format, or content that moved. */
export function snapshotRefusals(
  snapshot: IBrowserStoreSnapshot,
): IBrowserRefusal[] {
  if (
    snapshot?.format !== BROWSER_SNAPSHOT_FORMAT ||
    snapshot.formatVersion !== BROWSER_SNAPSHOT_FORMAT_VERSION
  ) {
    return [
      {
        code: BrowserRefusalCode.InvalidSnapshot,
        location: 'snapshot',
        detail: 'Unknown snapshot format or version',
      },
    ];
  }
  return findProofMismatches(snapshot).map((location) => ({
    code: BrowserRefusalCode.ProofMismatch,
    location,
    detail: 'Content does not match its recorded proof',
  }));
}
