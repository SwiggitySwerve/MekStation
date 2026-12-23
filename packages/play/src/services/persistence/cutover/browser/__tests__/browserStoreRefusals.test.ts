/**
 * Refusals, collisions and older schemas in the Phase 5 browser rehearsal.
 * Generated copies only: fake-indexeddb factories and in-memory Storage.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5: block activation on loss or ambiguity)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { IDBFactory } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';

import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_STORES,
} from '@/lib/p2p/matchLogStorageSchema';
import { STORES } from '@/services/persistence/IndexedDBService';

import {
  BrowserRefusalCode,
  captureBrowserStores,
  MEKSTATION_BROWSER_DB_NAME,
  parseBrowserSnapshot,
  serializeBrowserSnapshot,
  stageBrowserStores,
  type IBrowserStoreSnapshot,
} from '..';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => deserialize(serialize(value)) as T,
    configurable: true,
    writable: true,
  });
}

const COPY = {
  [MEKSTATION_BROWSER_DB_NAME]: 'copy-mekstation',
  [MATCH_LOG_DB_NAME]: 'copy-match-log',
};
const V4_STORES = Object.values(STORES).filter(
  (name) => name !== STORES.LEGACY_COMBAT_STATE_QUARANTINE,
);

function storage(initial: Record<string, string> = {}): Storage {
  const map = new Map(Object.entries(initial));
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (key: string) => map.get(key) ?? null,
    key: (index: number) => [...map.keys()][index] ?? null,
    removeItem: (key: string) => void map.delete(key),
    setItem: (key: string, value: string) => void map.set(key, value),
  } as Storage;
}

function createDb(
  factory: IDBFactory,
  name: string,
  version: number,
  stores: readonly (
    | string
    | { name: string; options: IDBObjectStoreParameters }
  )[],
  records: readonly { store: string; key?: IDBValidKey; value: unknown }[] = [],
): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name, version);
    request.onupgradeneeded = () => {
      for (const store of stores) {
        if (typeof store === 'string') request.result.createObjectStore(store);
        else request.result.createObjectStore(store.name, store.options);
      }
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      if (records.length === 0) {
        db.close();
        resolve();
        return;
      }
      const tx = db.transaction(
        [...new Set(records.map((r) => r.store))],
        'readwrite',
      );
      for (const record of records) {
        if (record.key === undefined)
          tx.objectStore(record.store).put(record.value);
        else tx.objectStore(record.store).put(record.value, record.key);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
  });
}

async function snapshotOf(
  factory: IDBFactory,
  local: Storage,
): Promise<IBrowserStoreSnapshot> {
  const result = await captureBrowserStores({
    localStorage: local,
    indexedDB: factory,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.refusals));
  return result.snapshot;
}

describe('browser store rehearsal refusals', () => {
  it('captures an older v4 database before its upgrade and restores it at v4', async () => {
    const source = new IDBFactory();
    await createDb(source, MEKSTATION_BROWSER_DB_NAME, 4, V4_STORES, [
      { store: STORES.CUSTOM_UNITS, key: 'u1', value: { id: 'u1' } },
    ]);
    const snapshot = await snapshotOf(source, storage());
    const db = snapshot.databases.find(
      (item) => item.name === MEKSTATION_BROWSER_DB_NAME,
    );
    expect(db?.version).toBe(4);
    expect(db?.stores.map((store) => store.name)).toEqual(
      [...V4_STORES].sort(),
    );

    const target = new IDBFactory();
    const staged = await stageBrowserStores(snapshot, {
      localStorage: storage(),
      indexedDB: target,
      databaseNames: COPY,
    });
    expect(staged).toMatchObject({
      status: 'staged',
      written: 1,
      reconciliation: { exact: true },
    });
    expect(
      (await target.databases()).find(
        (item) => item.name === COPY[MEKSTATION_BROWSER_DB_NAME],
      )?.version,
    ).toBe(4);
  });

  it('refuses unknown stores, newer versions, key generators and inexact values instead of skipping them', async () => {
    const source = new IDBFactory();
    await createDb(
      source,
      MEKSTATION_BROWSER_DB_NAME,
      5,
      [
        ...Object.values(STORES).filter((name) => name !== STORES.PILOTS),
        { name: STORES.PILOTS, options: { autoIncrement: true } },
        'mystery-store',
      ],
      [
        {
          store: STORES.CUSTOM_UNITS,
          key: 'u1',
          value: { id: 'u1', extras: new Map([['a', 1]]) },
        },
        { store: STORES.CUSTOM_UNITS, key: 'u2', value: { id: 'u2' } },
      ],
    );
    await createDb(
      source,
      MATCH_LOG_DB_NAME,
      4,
      Object.values(MATCH_LOG_STORES),
    );

    const result = await captureBrowserStores({
      localStorage: storage(),
      indexedDB: source,
    });

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(
      result.refusals.map((r) => [r.code, r.location, r.key, r.detail]),
    ).toEqual(
      expect.arrayContaining([
        [
          BrowserRefusalCode.UnrecognizedObjectStore,
          `${MEKSTATION_BROWSER_DB_NAME}/mystery-store`,
          undefined,
          expect.any(String),
        ],
        [
          BrowserRefusalCode.AutoIncrementStore,
          `${MEKSTATION_BROWSER_DB_NAME}/${STORES.PILOTS}`,
          undefined,
          expect.any(String),
        ],
        [
          BrowserRefusalCode.UnsupportedValue,
          `${MEKSTATION_BROWSER_DB_NAME}/${STORES.CUSTOM_UNITS}`,
          '["s","u1"]',
          'unsupported Map at $.extras',
        ],
        [
          BrowserRefusalCode.UnsupportedDatabaseVersion,
          MATCH_LOG_DB_NAME,
          undefined,
          'Version 4 is newer than 3',
        ],
      ]),
    );
    expect(result.refusals).toHaveLength(4);
  });

  it('refuses collisions and foreign target entries before writing anything', async () => {
    const source = new IDBFactory();
    await createDb(
      source,
      MEKSTATION_BROWSER_DB_NAME,
      5,
      Object.values(STORES),
      [
        {
          store: STORES.CUSTOM_UNITS,
          key: 'u1',
          value: { id: 'u1', version: 2 },
        },
      ],
    );
    const snapshot = await snapshotOf(
      source,
      storage({ 'campaign-c1': '{"state":{"id":"c1"}}' }),
    );

    const collidingLocal = storage({
      'campaign-c1': '{"state":{"id":"c1","edited":true}}',
      'campaign-c9': '{}',
    });
    const target = new IDBFactory();
    const local = await stageBrowserStores(snapshot, {
      localStorage: collidingLocal,
      indexedDB: target,
      databaseNames: COPY,
    });
    expect(local.status).toBe('refused');
    if (local.status !== 'refused') return;
    expect(local.refusals.map((r) => [r.code, r.key])).toEqual([
      [BrowserRefusalCode.TargetForeignEntry, 'campaign-c9'],
      [BrowserRefusalCode.KeyCollision, 'campaign-c1'],
    ]);
    expect(collidingLocal.getItem('campaign-c1')).toBe(
      '{"state":{"id":"c1","edited":true}}',
    );
    expect(await target.databases()).toEqual([]);

    await createDb(
      target,
      COPY[MEKSTATION_BROWSER_DB_NAME],
      5,
      Object.values(STORES),
      [
        {
          store: STORES.CUSTOM_UNITS,
          key: 'u1',
          value: { id: 'u1', version: 3 },
        },
      ],
    );
    const idb = await stageBrowserStores(snapshot, {
      localStorage: storage(),
      indexedDB: target,
      databaseNames: COPY,
    });
    expect(idb).toMatchObject({
      status: 'refused',
      refusals: [
        {
          code: BrowserRefusalCode.KeyCollision,
          location: `${COPY[MEKSTATION_BROWSER_DB_NAME]}/${STORES.CUSTOM_UNITS}`,
          key: '["s","u1"]',
        },
      ],
    });
  });

  it('refuses a source-named target, an older existing copy and a tampered backup', async () => {
    const source = new IDBFactory();
    await createDb(
      source,
      MEKSTATION_BROWSER_DB_NAME,
      5,
      Object.values(STORES),
      [{ store: STORES.PILOTS, key: 'p1', value: { id: 'p1' } }],
    );
    const snapshot = await snapshotOf(source, storage());

    const sameName = await stageBrowserStores(snapshot, {
      localStorage: storage(),
      indexedDB: source,
      databaseNames: {
        [MEKSTATION_BROWSER_DB_NAME]: MEKSTATION_BROWSER_DB_NAME,
      },
    });
    expect(sameName).toMatchObject({
      status: 'refused',
      refusals: [{ code: BrowserRefusalCode.TargetIsSource }],
    });

    const target = new IDBFactory();
    await createDb(target, COPY[MEKSTATION_BROWSER_DB_NAME], 3, [
      'custom-units',
    ]);
    const older = await stageBrowserStores(snapshot, {
      localStorage: storage(),
      indexedDB: target,
      databaseNames: COPY,
    });
    expect(older).toMatchObject({
      status: 'refused',
      refusals: [{ code: BrowserRefusalCode.TargetNotFresh }],
    });
    expect((await target.databases())[0].version).toBe(3);

    const tampered = serializeBrowserSnapshot(snapshot).replace(
      '\\"p1\\"]',
      '\\"p2\\"]',
    );
    expect(tampered).not.toBe(serializeBrowserSnapshot(snapshot));
    const parsed = parseBrowserSnapshot(tampered);
    expect(parsed.ok).toBe(false);
    if (parsed.ok) return;
    expect(parsed.refusals[0]).toMatchObject({
      code: BrowserRefusalCode.ProofMismatch,
    });
    const forged = JSON.parse(tampered) as IBrowserStoreSnapshot;
    const staged = await stageBrowserStores(forged, {
      localStorage: storage(),
      indexedDB: new IDBFactory(),
      databaseNames: COPY,
    });
    expect(staged.status).toBe('refused');
  });
});
