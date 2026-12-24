/**
 * Stages (or restores) a snapshot into fresh copy targets.
 *
 * Copies only: every database goes to a differently named copy and nothing
 * already in a target is overwritten or deleted. A target entry with the same
 * key and identical content counts as already present, so a repeat after an
 * interruption resumes safely. A differing entry under a snapshot key is a
 * collision and a key the snapshot lacks is foreign; either refuses the whole
 * stage before any record is written, reporting both sides' keys.
 */

import { entryAt } from '@/utils/indexed';

import {
  IdbOpenRefused,
  openFreshOrSameVersion,
  readAllStores,
} from './browserIdbRequests';
import {
  decodeStructuredValue,
  encodeStructuredValue,
} from './browserSnapshotCodec';
import { findProofMismatches } from './browserSnapshotProofs';
import {
  BROWSER_SNAPSHOT_FORMAT,
  BROWSER_SNAPSHOT_FORMAT_VERSION,
  BrowserRefusalCode,
  type IBrowserRefusal,
  type IBrowserStoreHandles,
  type IBrowserStoreSnapshot,
  type ICapturedDatabase,
  type ICapturedRecord,
  type ICapturedStore,
} from './browserStoreTypes';
import {
  reconcileBrowserStores,
  type IReconciliationReport,
} from './reconcileBrowserStores';

export interface IStageTarget extends IBrowserStoreHandles {
  /** Source database name -> copy name. Copy names must differ. */
  readonly databaseNames: Readonly<Record<string, string>>;
}

export interface IStageProgress {
  readonly location: string;
  readonly written: number;
}

export interface IStageOptions {
  readonly signal?: AbortSignal;
  readonly chunkSize?: number;
  /** Called after each committed chunk. */
  readonly onChunkCommitted?: (progress: IStageProgress) => void;
}

export type StageResult =
  | {
      readonly status: 'staged';
      readonly written: number;
      readonly alreadyPresent: number;
      readonly reconciliation: IReconciliationReport;
    }
  | {
      readonly status: 'refused';
      readonly refusals: readonly IBrowserRefusal[];
    }
  | {
      readonly status: 'interrupted';
      readonly written: number;
      readonly alreadyPresent: number;
      readonly detail: string;
    };

interface IPlan {
  readonly location: string;
  readonly missing: readonly ICapturedRecord[];
  readonly present: number;
}

class StageInterrupted extends Error {}

function errorText(error: unknown): string {
  return error instanceof Error
    ? `${error.name}: ${error.message}`
    : String(error);
}

function validateSnapshot(snapshot: IBrowserStoreSnapshot): IBrowserRefusal[] {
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

function planKeyed(
  location: string,
  expected: readonly ICapturedRecord[],
  existing: ReadonlyMap<string, string>,
  refusals: IBrowserRefusal[],
): IPlan {
  const expectedKeys = new Set(expected.map((record) => record.key));
  for (const key of existing.keys()) {
    if (!expectedKeys.has(key)) {
      refusals.push({
        code: BrowserRefusalCode.TargetForeignEntry,
        location,
        key,
        detail: 'Target holds a key the snapshot does not',
      });
    }
  }
  const missing: ICapturedRecord[] = [];
  let present = 0;
  for (const record of expected) {
    const current = existing.get(record.key);
    if (current === undefined) missing.push(record);
    else if (current === record.value) present += 1;
    else {
      refusals.push({
        code: BrowserRefusalCode.KeyCollision,
        location,
        key: record.key,
        detail: 'Target holds different content under this key',
      });
    }
  }
  return { location, missing, present };
}

function planLocalStorage(
  snapshot: IBrowserStoreSnapshot,
  storage: Storage | null,
  refusals: IBrowserRefusal[],
): IPlan | null {
  if (!snapshot.localStorage.present) return null;
  if (!storage) {
    refusals.push({
      code: BrowserRefusalCode.TargetNotFresh,
      location: 'localStorage',
      detail: 'Snapshot holds localStorage but no target storage was given',
    });
    return null;
  }
  const existing = new Map<string, string>();
  for (let i = 0; i < storage.length; i += 1) {
    const key = storage.key(i);
    const value = key === null ? null : storage.getItem(key);
    if (key !== null && value !== null) existing.set(key, value);
  }
  const entries = snapshot.localStorage.entries.map((entry) => ({
    key: entry.key,
    value: entry.value,
    proof: entry.proof,
  }));
  return planKeyed('localStorage', entries, existing, refusals);
}

function sameSchema(db: IDBDatabase, captured: ICapturedDatabase): boolean {
  return (
    JSON.stringify(Array.from(db.objectStoreNames).sort()) ===
    JSON.stringify(captured.stores.map((store) => store.name).sort())
  );
}

export function createSchema(
  db: IDBDatabase,
  captured: ICapturedDatabase,
): void {
  for (const store of captured.stores) {
    const objectStore = db.createObjectStore(store.name, {
      keyPath:
        store.keyPath === null ? null : (store.keyPath as string | string[]),
      autoIncrement: store.autoIncrement,
    });
    for (const index of store.indexes) {
      objectStore.createIndex(index.name, index.keyPath as string | string[], {
        unique: index.unique,
        multiEntry: index.multiEntry,
      });
    }
  }
}

async function planDatabase(
  factory: IDBFactory,
  captured: ICapturedDatabase,
  targetName: string,
  refusals: IBrowserRefusal[],
): Promise<{ db: IDBDatabase; plans: Map<string, IPlan> } | null> {
  let db: IDBDatabase;
  try {
    db = await openFreshOrSameVersion(
      factory,
      targetName,
      captured.version ?? 1,
      (created) => createSchema(created, captured),
    );
  } catch (error) {
    refusals.push({
      code:
        error instanceof IdbOpenRefused
          ? BrowserRefusalCode.TargetNotFresh
          : BrowserRefusalCode.DatabaseUnreadable,
      location: targetName,
      detail: errorText(error),
    });
    return null;
  }
  const raws = await readAllStores(db);
  const schemaRefusal = (detail: string): IBrowserRefusal => ({
    code: BrowserRefusalCode.TargetSchemaMismatch,
    location: targetName,
    detail,
  });
  if (!sameSchema(db, captured)) {
    refusals.push(
      schemaRefusal('Target object stores differ from the snapshot'),
    );
    db.close();
    return null;
  }
  const plans = new Map<string, IPlan>();
  for (const store of captured.stores) {
    const raw = raws.find((item) => item.name === store.name);
    const shape = JSON.stringify([
      store.keyPath,
      store.autoIncrement,
      store.indexes,
    ]);
    const indexes = [...(raw?.indexes ?? [])].sort((a, b) =>
      a.name < b.name ? -1 : a.name > b.name ? 1 : 0,
    );
    if (
      !raw ||
      JSON.stringify([raw.keyPath, raw.autoIncrement, indexes]) !== shape
    ) {
      refusals.push(
        schemaRefusal(`Store ${store.name} differs from the snapshot`),
      );
      continue;
    }
    const existing = new Map<string, string>();
    raw.keys.forEach((key, i) => {
      const encodedKey = encodeStructuredValue(key, '$key');
      const encodedValue = encodeStructuredValue(raw.values[i]);
      existing.set(
        encodedKey.ok ? encodedKey.encoded : `#unencodable-${i}`,
        encodedValue.ok ? encodedValue.encoded : `#unencodable-${i}`,
      );
    });
    plans.set(
      store.name,
      planKeyed(
        `${targetName}/${store.name}`,
        store.records,
        existing,
        refusals,
      ),
    );
  }
  return { db, plans };
}

function checkSignal(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new StageInterrupted('Staging was cancelled');
}

function writeChunk(
  db: IDBDatabase,
  store: ICapturedStore,
  chunk: readonly ICapturedRecord[],
): Promise<void> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(store.name, 'readwrite');
    const objectStore = transaction.objectStore(store.name);
    for (const record of chunk) {
      const value = decodeStructuredValue(record.value);
      if (store.keyPath === null) {
        objectStore.put(
          value,
          decodeStructuredValue(record.key) as IDBValidKey,
        );
      } else objectStore.put(value);
    }
    transaction.oncomplete = () => resolve();
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('Write aborted'));
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('Write failed'));
  });
}

export async function stageBrowserStores(
  snapshot: IBrowserStoreSnapshot,
  target: IStageTarget,
  options: IStageOptions = {},
): Promise<StageResult> {
  const refusals = validateSnapshot(snapshot);
  if (refusals.length > 0) return { status: 'refused', refusals };
  const chunkSize = Math.max(1, options.chunkSize ?? 200);
  const present = snapshot.databases.filter((db) => db.present);
  for (const db of present) {
    const targetName = target.databaseNames[db.name];
    if (!targetName || targetName === db.name) {
      refusals.push({
        code: BrowserRefusalCode.TargetIsSource,
        location: db.name,
        detail: 'Each database needs a copy name different from its source',
      });
    }
  }
  if (present.length > 0 && !target.indexedDB) {
    refusals.push({
      code: BrowserRefusalCode.TargetNotFresh,
      location: 'indexedDB',
      detail: 'Snapshot holds databases but no target IDBFactory was given',
    });
  }
  const localPlan = planLocalStorage(snapshot, target.localStorage, refusals);
  if (refusals.length > 0) return { status: 'refused', refusals };

  const opened: {
    db: IDBDatabase;
    captured: ICapturedDatabase;
    plans: Map<string, IPlan>;
  }[] = [];
  try {
    for (const captured of present) {
      const planned = await planDatabase(
        target.indexedDB as IDBFactory,
        captured,
        entryAt(target.databaseNames, captured.name),
        refusals,
      );
      if (planned) opened.push({ ...planned, captured });
    }
    if (refusals.length > 0) return { status: 'refused', refusals };

    let written = 0;
    const alreadyPresent =
      (localPlan?.present ?? 0) +
      opened.reduce(
        (sum, item) =>
          sum + [...item.plans.values()].reduce((s, p) => s + p.present, 0),
        0,
      );
    try {
      if (localPlan && target.localStorage) {
        for (let i = 0; i < localPlan.missing.length; i += chunkSize) {
          checkSignal(options.signal);
          for (const record of localPlan.missing.slice(i, i + chunkSize)) {
            target.localStorage.setItem(record.key, record.value);
            written += 1;
          }
          options.onChunkCommitted?.({ location: 'localStorage', written });
        }
      }
      for (const { db, captured, plans } of opened) {
        for (const store of captured.stores) {
          const plan = plans.get(store.name);
          if (!plan) continue;
          const missing = plan.missing;
          for (let i = 0; i < missing.length; i += chunkSize) {
            checkSignal(options.signal);
            const chunk = missing.slice(i, i + chunkSize);
            await writeChunk(db, store, chunk);
            written += chunk.length;
            options.onChunkCommitted?.({ location: plan.location, written });
          }
        }
      }
    } catch (error) {
      return {
        status: 'interrupted',
        written,
        alreadyPresent,
        detail: errorText(error),
      };
    }
    for (const { db } of opened) db.close();
    opened.length = 0;
    const reconciliation = await reconcileBrowserStores(
      snapshot,
      target,
      target.databaseNames,
    );
    return { status: 'staged', written, alreadyPresent, reconciliation };
  } finally {
    for (const { db } of opened) db.close();
  }
}
