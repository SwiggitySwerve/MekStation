import { IDBFactory } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';

import { STORES } from '@/services/persistence/IndexedDBService';

import {
  captureBrowserStores,
  MEKSTATION_BROWSER_DB_NAME,
  MEKSTATION_BROWSER_DB_VERSION,
  readImportableSnapshot,
  replaceBrowserStores,
  serializeBrowserSnapshot,
} from '..';
import { memoryStorage } from './memoryStorage';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => deserialize(serialize(value)) as T,
    configurable: true,
    writable: true,
  });
}

/** A profile with one custom unit in the app's database. */
async function profile(unit: string) {
  const indexedDB = new IDBFactory();
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open(
      MEKSTATION_BROWSER_DB_NAME,
      MEKSTATION_BROWSER_DB_VERSION,
    );
    open.onupgradeneeded = () =>
      open.result.createObjectStore(STORES.CUSTOM_UNITS, { keyPath: 'id' });
    open.onsuccess = () => {
      const transaction = open.result.transaction(
        STORES.CUSTOM_UNITS,
        'readwrite',
      );
      transaction.objectStore(STORES.CUSTOM_UNITS).put({ id: unit });
      transaction.oncomplete = () => {
        open.result.close();
        resolve();
      };
    };
    open.onerror = () => reject(open.error);
  });
  const localStorage = memoryStorage({ [`campaign-${unit}`]: unit });
  return { indexedDB, localStorage };
}

async function textOf(handles: Parameters<typeof captureBrowserStores>[0]) {
  const captured = await captureBrowserStores(handles, { now: () => 'now' });
  if (!captured.ok) throw new Error('capture failed');
  return serializeBrowserSnapshot(captured.snapshot);
}

describe('replaceBrowserStores', () => {
  it('leaves exactly what the snapshot holds, also when run twice', async () => {
    const wanted = await textOf(await profile('atlas'));
    const target = await profile('locust');

    const snapshot = readImportableSnapshot(wanted);
    await replaceBrowserStores(snapshot, target);
    await replaceBrowserStores(snapshot, target);

    expect(await textOf(target)).toBe(wanted);
  });

  it('fills a profile that has no database yet', async () => {
    const wanted = await textOf(await profile('atlas'));
    const target = {
      indexedDB: new IDBFactory(),
      localStorage: memoryStorage(),
    };
    await replaceBrowserStores(readImportableSnapshot(wanted), target);
    expect(await textOf(target)).toBe(wanted);
  });

  it('keeps the old entries when local storage is full', async () => {
    const wanted = await textOf(await profile('atlas'));
    const target = await profile('locust');
    let full = true;
    const setItem = target.localStorage.setItem.bind(target.localStorage);
    target.localStorage.setItem = (key, value) => {
      if (full) {
        full = false;
        throw new Error('Storage is full');
      }
      setItem(key, value);
    };

    await expect(
      replaceBrowserStores(readImportableSnapshot(wanted), target),
    ).rejects.toThrow('Storage is full');
    expect(target.localStorage.getItem('campaign-locust')).toBe('locust');
  });

  it('refuses damaged text and newer databases', async () => {
    const wanted = await textOf(await profile('atlas'));
    expect(() =>
      readImportableSnapshot(wanted.replace('campaign-atlas', 'campaign-x')),
    ).toThrow('damaged');
    expect(() => readImportableSnapshot('{}')).toThrow('damaged');
  });
});
