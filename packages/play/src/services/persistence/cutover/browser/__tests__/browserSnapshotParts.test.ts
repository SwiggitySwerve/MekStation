/**
 * A snapshot leaves and comes back in parts, so that the length of a player's
 * battle history does not matter. The file must stay the one earlier versions
 * write and read.
 */
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';

import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_DB_VERSION,
  MATCH_LOG_STORES,
} from '@/lib/p2p/matchLogStorageSchema';
import { STORES } from '@/services/persistence/IndexedDBService';

import {
  captureBrowserStores,
  countBrowserRecords,
  type IBrowserStoreHandles,
  MEKSTATION_BROWSER_DB_NAME,
  MEKSTATION_BROWSER_DB_VERSION,
  parseBrowserSnapshot,
  readBrowserSnapshot,
  replaceBrowserStores,
  serializeBrowserSnapshot,
  type SnapshotSource,
} from '..';
import { memoryStorage } from './memoryStorage';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => deserialize(serialize(value)) as T,
    configurable: true,
    writable: true,
  });
}
Object.defineProperty(globalThis, 'IDBKeyRange', {
  value: IDBKeyRange,
  configurable: true,
  writable: true,
});

const now = () => '2026-12-25T00:00:00.000Z';
const EVENTS = 250;
/** Everything that is easy to cut or escape wrongly. */
const AWKWARD = 'Größe 😀 "} \\" \\\\ ],"proof":"x"} \ud800 ';

async function fill(
  factory: IDBFactory,
  name: string,
  version: number,
  stores: Record<string, readonly unknown[]>,
): Promise<void> {
  const open = factory.open(name, version);
  open.onupgradeneeded = () => {
    for (const store of Object.keys(stores)) {
      open.result.createObjectStore(store, {
        keyPath:
          store === MATCH_LOG_STORES.MATCH_EVENTS
            ? ['matchId', 'sequence']
            : 'id',
      });
    }
  };
  await new Promise<void>((resolve, reject) => {
    open.onsuccess = () => resolve();
    open.onerror = () => reject(open.error);
  });
  await put(open.result, stores);
  open.result.close();
}

function put(db: IDBDatabase, stores: Record<string, readonly unknown[]>) {
  const transaction = db.transaction(Object.keys(stores), 'readwrite');
  for (const [store, values] of Object.entries(stores)) {
    for (const value of values) transaction.objectStore(store).put(value);
  }
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error);
  });
}

/** A profile with one design, one campaign and a battle of many events. */
async function profile(name: string, events = EVENTS) {
  const indexedDB = new IDBFactory();
  await fill(
    indexedDB,
    MEKSTATION_BROWSER_DB_NAME,
    MEKSTATION_BROWSER_DB_VERSION,
    { [STORES.CUSTOM_UNITS]: [{ id: name, note: AWKWARD, tons: -0 }] },
  );
  await fill(indexedDB, MATCH_LOG_DB_NAME, MATCH_LOG_DB_VERSION, {
    [MATCH_LOG_STORES.MATCH_EVENTS]: Array.from(
      { length: events },
      (_, sequence) => ({
        matchId: name,
        sequence,
        event: { text: `${sequence} ${AWKWARD.repeat(150)}` },
      }),
    ),
  });
  const localStorage = memoryStorage({ [`campaign-${name}`]: AWKWARD });
  return { indexedDB, localStorage };
}

async function wholeText(handles: IBrowserStoreHandles): Promise<string> {
  const captured = await captureBrowserStores(handles, { now });
  if (!captured.ok) throw new Error('capture failed');
  return serializeBrowserSnapshot(captured.snapshot);
}

/** Text as the desktop app hands it out, `size` bytes at a time. */
function sourceOf(text: string, size = 100_000): SnapshotSource {
  const bytes = new TextEncoder().encode(text);
  return async (at) => {
    await new Promise((resolve) => setTimeout(resolve, 0));
    return bytes.slice(at, at + size);
  };
}

describe('a snapshot in parts', () => {
  it('is the text of the whole, in more than one part', async () => {
    const mine = await profile('atlas');
    const parts: string[] = [];
    const progress: number[] = [];

    const captured = await captureBrowserStores(mine, {
      now,
      write: async (part) => void parts.push(part),
      onProgress: (records) => progress.push(records),
    });

    expect(captured.ok).toBe(true);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.join('') === (await wholeText(mine))).toBe(true);
    // Earlier versions read a file in one piece.
    expect(parseBrowserSnapshot(parts.join('')).ok).toBe(true);
    expect(progress.at(-1)).toBe(await countBrowserRecords(mine));
  });

  it('holds what was stored when it began, though a battle goes on', async () => {
    const mine = await profile('atlas');
    const before = await wholeText(mine);
    const open = mine.indexedDB.open(MATCH_LOG_DB_NAME);
    await new Promise((resolve) => (open.onsuccess = resolve));
    let played: Promise<void> | null = null;
    const parts: string[] = [];

    await captureBrowserStores(mine, {
      now,
      write: async (part) => {
        parts.push(part);
        played ??= put(open.result, {
          [MATCH_LOG_STORES.MATCH_EVENTS]: [
            { matchId: 'atlas', sequence: EVENTS, event: {} },
            { matchId: 'later', sequence: 0, event: {} },
          ],
        });
        await new Promise((resolve) => setTimeout(resolve, 5));
      },
    });

    expect(parts.join('') === before).toBe(true);
    // The battle lost nothing either.
    await played;
    open.result.close();
    expect(await countBrowserRecords(mine)).toBe(EVENTS + 4);
  });

  it('fails with the reason when a part cannot be stored', async () => {
    const write = async () => {
      throw new Error('The disk is full.');
    };
    await expect(
      captureBrowserStores(await profile('atlas'), { write }),
    ).rejects.toThrow('The disk is full.');
  });

  it.each([7, 100_000])(
    'comes back exactly from pieces of %i bytes',
    async (size) => {
      const wanted = await wholeText(
        await profile('atlas', size < 100 ? 3 : EVENTS),
      );
      const target = await profile('locust', 5);

      await replaceBrowserStores(sourceOf(wanted, size), target);

      expect((await wholeText(target)) === wanted).toBe(true);
    },
  );

  it('reads a whole number of records', async () => {
    const mine = await profile('atlas');
    const { records } = await readBrowserSnapshot(
      sourceOf(await wholeText(mine)),
    );
    expect(records).toBe(await countBrowserRecords(mine));
  });
});

describe('a snapshot that cannot be used', () => {
  const damages: readonly (readonly [string, (text: string) => string])[] = [
    ['cut in half', (text) => text.slice(0, text.length / 2)],
    ['without its last character', (text) => text.slice(0, -1)],
    ['empty', () => ''],
    ['followed by more', (text) => `${text}{}`],
    ['of another format', (text) => text.replace('snapshot"', 'other"')],
    ['with one changed letter', (text) => text.replace('249 Gr', '249 Br')],
    ['with a changed key', (text) => text.replace(',249]', ',248]')],
    [
      'with a missing record',
      (text) => {
        const snapshot = JSON.parse(text);
        snapshot.databases[1].stores[0].records.splice(7, 1);
        return JSON.stringify(snapshot);
      },
    ],
    [
      'with a changed campaign',
      (text) => text.replace('campaign-atlas', 'campaign-x'),
    ],
    [
      'with a changed store',
      (text) => text.replace('"category":"match-events"', '"records":[]'),
    ],
  ];

  it.each(damages)('%s changes nothing', async (_name, damage) => {
    const good = await wholeText(await profile('atlas'));
    const bad = damage(good);
    expect(bad === good).toBe(false);
    const target = await profile('locust', 5);
    const before = await wholeText(target);

    await expect(replaceBrowserStores(sourceOf(bad), target)).rejects.toThrow(
      'The page data in the file is damaged.',
    );
    expect((await wholeText(target)) === before).toBe(true);
  });

  it('from a newer version is refused before anything changes', async () => {
    const text = await wholeText(await profile('atlas'));
    const target = await profile('locust', 5);
    const before = await wholeText(target);
    const newer = text.replace(
      `"version":${MATCH_LOG_DB_VERSION}`,
      `"version":${MATCH_LOG_DB_VERSION + 1}`,
    );

    await expect(replaceBrowserStores(sourceOf(newer), target)).rejects.toThrow(
      'saved by a newer version',
    );
    expect((await wholeText(target)) === before).toBe(true);
  });

  it('that breaks off while it is written leaves that database as it was', async () => {
    const wanted = await wholeText(await profile('atlas'));
    const target = await profile('locust', 5);
    const eventsOf = async () => {
      const text = await wholeText(target);
      return text.slice(text.indexOf(`"name":"${MATCH_LOG_DB_NAME}"`));
    };
    const before = await eventsOf();
    const read = sourceOf(wanted);
    let starts = 0;

    await expect(
      replaceBrowserStores(async (at) => {
        if (at === 0) starts += 1;
        if (starts === 2 && at > wanted.length / 2) {
          throw new Error('The file is gone.');
        }
        return read(at);
      }, target),
    ).rejects.toThrow('The file is gone.');
    expect((await eventsOf()).split('"proof"').slice(0, -1)).toEqual(
      before.split('"proof"').slice(0, -1),
    );
  });
});
