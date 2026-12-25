/**
 * Content proofs for a browser snapshot. Every proof is SHA-256 over exact
 * captured strings, so any changed byte, key, schema field or record count
 * changes the store, database and snapshot proofs. `capturedAt` is excluded,
 * so two captures of identical content carry the same proof.
 */

import { sha256Sync } from '@/utils/events/hashUtils';

import {
  BROWSER_SNAPSHOT_FORMAT,
  BROWSER_SNAPSHOT_FORMAT_VERSION,
  BrowserRefusalCode,
  type IBrowserRefusal,
  type IBrowserStoreSnapshot,
  type ICapturedDatabase,
  type ICapturedLocalStorage,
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

export function storeProof(store: Omit<ICapturedStore, 'proof'>): string {
  return sha256Sync(
    JSON.stringify([
      store.name,
      store.keyPath,
      store.autoIncrement,
      store.indexes.map((index) => [
        index.name,
        index.keyPath,
        index.unique,
        index.multiEntry,
      ]),
      store.records.map((record) => [record.key, record.proof]),
    ]),
  );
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

/** Recomputes every proof; returns the locations whose proof disagrees. */
function findProofMismatches(
  snapshot: IBrowserStoreSnapshot,
): readonly string[] {
  const mismatches: string[] = [];
  for (const entry of snapshot.localStorage.entries) {
    if (valueProof(entry.value) !== entry.proof) {
      mismatches.push(`localStorage:${entry.key}`);
    }
  }
  if (
    localStorageProof(
      snapshot.localStorage.present,
      snapshot.localStorage.entries,
    ) !== snapshot.localStorage.proof
  ) {
    mismatches.push('localStorage');
  }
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
