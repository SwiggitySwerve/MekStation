import 'fake-indexeddb/auto';
import { forceCloseDatabase, IDBFactory } from 'fake-indexeddb';

import { createPendingOutcomePublication } from '@/engine/combatOutcomeJournal';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';

if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T,
    writable: true,
    configurable: true,
  });
}

import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  type IGameEvent,
  type IGameSession,
} from '@/types/gameplay/GameSessionInterfaces';

import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_DB_VERSION,
  MATCH_LOG_STORES,
  MatchLogStorage,
  MatchLogStorageUnavailableError,
  type IMatchEventRecord,
} from '../matchLogStorage';

const BASE_TIME = '2026-04-30T00:00:00.000Z';

let dbCounter = 0;

function nextDbName(): string {
  dbCounter += 1;
  return `${MATCH_LOG_DB_NAME}-test-${dbCounter}`;
}

function installFreshIndexedDB(): void {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: new IDBFactory(),
    writable: true,
    configurable: true,
  });
}

function makeEvent(matchId: string, sequence: number): IGameEvent {
  return {
    id: `${matchId}-${sequence}`,
    gameId: matchId,
    sequence,
    timestamp: BASE_TIME,
    type: GameEventType.GameStarted,
    turn: 1,
    phase: GamePhase.Initiative,
    payload: {
      firstSide: GameSide.Player,
    },
  };
}

function openRawDatabase(
  dbName: string,
  version: number,
  upgrade?: (db: IDBDatabase) => void,
): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = globalThis.indexedDB.open(dbName, version);
    request.onupgradeneeded = () => {
      upgrade?.(request.result);
    };
    request.onsuccess = () => {
      resolve(request.result);
    };
    request.onerror = () => {
      reject(request.error ?? new Error('Failed to open raw database'));
    };
  });
}

function getRawRecord<T>(dbName: string, storeName: string, key: IDBValidKey) {
  return openRawDatabase(dbName, MATCH_LOG_DB_VERSION).then(
    (db) =>
      new Promise<T | undefined>((resolve, reject) => {
        const request = db
          .transaction(storeName, 'readonly')
          .objectStore(storeName)
          .get(key);
        request.onsuccess = () => {
          db.close();
          resolve(request.result as T | undefined);
        };
        request.onerror = () => {
          db.close();
          reject(request.error ?? new Error('Failed to read raw record'));
        };
      }),
  );
}

describe('MatchLogStorage', () => {
  beforeEach(() => {
    installFreshIndexedDB();
  });

  it('atomically journals new terminal events as pending and preserves acknowledged receipts on duplicate appends', async () => {
    const storage = new MatchLogStorage({
      dbName: nextDbName(),
      now: () => BASE_TIME,
      scheduleFrame: () => undefined,
    });
    const ended: IGameEvent = {
      ...makeEvent('publication', 1),
      type: GameEventType.GameEnded,
      payload: { winner: GameSide.Player, reason: 'concede' },
    };
    const write = storage.appendEvent(
      'publication',
      ended,
      createPendingOutcomePublication('publication', ended),
    );
    await storage.flushPendingWrites();
    await write;
    expect(
      await storage.getOutcomePublication('publication', ended.id),
    ).toEqual({
      matchId: 'publication',
      terminalEventId: ended.id,
      terminalSequence: ended.sequence,
      createdAt: ended.timestamp,
      state: 'pending',
    });
    await storage.acknowledgeOutcomePublication('publication', ended.id);
    const receipt = await storage.getOutcomePublication(
      'publication',
      ended.id,
    );
    expect(receipt).toEqual(
      expect.objectContaining({
        state: 'acknowledged',
        acknowledgedAt: BASE_TIME,
      }),
    );
    const duplicate = storage.appendEvent('publication', ended);
    await storage.flushPendingWrites();
    await duplicate;
    expect(
      await storage.getOutcomePublication('publication', ended.id),
    ).toEqual(receipt);
    storage.close();
  });

  it('rolls back the terminal event and pending receipt when another append aborts its batch', async () => {
    const storage = new MatchLogStorage({
      dbName: nextDbName(),
      now: () => BASE_TIME,
      scheduleFrame: () => undefined,
    });
    const ended: IGameEvent = {
      ...makeEvent('rollback-publication', 1),
      type: GameEventType.GameEnded,
      payload: { winner: GameSide.Player, reason: 'concede' },
    };
    const writes = Promise.allSettled([
      storage.appendEvent(
        'rollback-publication',
        ended,
        createPendingOutcomePublication('rollback-publication', ended),
      ),
      storage.appendEvent(
        'rollback-publication',
        makeEvent('rollback-publication', 2),
      ),
    ]);
    // Keep the deliberately invalid key below the guarded append seam, in
    // the same real transaction as the terminal event and pending receipt.
    const putFault = injectRawInvalidSequence('rollback-publication', 2);
    try {
      await expect(storage.flushPendingWrites()).rejects.toThrow();
      await writes;
      expect(await storage.getEventsForMatch('rollback-publication')).toEqual(
        [],
      );
      expect(
        await storage.getOutcomePublication('rollback-publication', ended.id),
      ).toBeUndefined();
    } finally {
      putFault.mockRestore();
      storage.close();
    }
  });

  it('preserves legacy version-two events without inventing pending publication receipts during migration', async () => {
    const dbName = nextDbName();
    const db = await openRawDatabase(dbName, 2, (legacy) => {
      legacy.createObjectStore('matchEvents', {
        keyPath: ['matchId', 'sequence'],
      });
      legacy.createObjectStore('matches', { keyPath: 'matchId' });
    });
    const ended: IGameEvent = {
      ...makeEvent('legacy-completed', 1),
      type: GameEventType.GameEnded,
      payload: { winner: GameSide.Player, reason: 'concede' },
    };
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('matchEvents', 'readwrite');
      transaction.objectStore('matchEvents').put({
        matchId: 'legacy-completed',
        sequence: ended.sequence,
        event: ended,
        savedAt: BASE_TIME,
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    const storage = new MatchLogStorage({ dbName });
    await storage.initialize();
    expect(await storage.getEventsForMatch('legacy-completed')).toEqual([
      ended,
    ]);
    expect(
      await storage.getOutcomePublication('legacy-completed', ended.id),
    ).toBeUndefined();
    const replayed = storage.appendEvent('legacy-completed', ended);
    await storage.flushPendingWrites();
    await replayed;
    expect(
      await storage.getOutcomePublication('legacy-completed', ended.id),
    ).toBeUndefined();
    storage.close();
    const migrated = await openRawDatabase(dbName, MATCH_LOG_DB_VERSION);
    expect(
      migrated.objectStoreNames.contains(MATCH_LOG_STORES.OUTCOME_PUBLICATIONS),
    ).toBe(true);
    migrated.close();
  });

  it('rejects corrupt receipts instead of treating them as absent historical delivery', async () => {
    const dbName = nextDbName();
    const storage = new MatchLogStorage({ dbName });
    await storage.initialize();
    storage.close();
    const db = await openRawDatabase(dbName, MATCH_LOG_DB_VERSION);
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction(
        MATCH_LOG_STORES.OUTCOME_PUBLICATIONS,
        'readwrite',
      );
      transaction.objectStore(MATCH_LOG_STORES.OUTCOME_PUBLICATIONS).put({
        matchId: 'corrupt',
        terminalEventId: 'terminal',
        state: 'pending',
      });
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    await expect(
      storage.getOutcomePublication('corrupt', 'terminal'),
    ).rejects.toThrow('corrupt');
    await expect(
      storage.acknowledgeOutcomePublication('corrupt', 'terminal'),
    ).rejects.toThrow('corrupt');
    storage.close();
  });

  it('does not invent an acknowledgement for a missing publication record', async () => {
    const storage = new MatchLogStorage({ dbName: nextDbName() });
    await expect(
      storage.acknowledgeOutcomePublication('missing', 'terminal'),
    ).rejects.toThrow('missing');
    expect(
      await storage.getOutcomePublication('missing', 'terminal'),
    ).toBeUndefined();
    storage.close();
  });

  it('rejects publication intent that belongs to another match before writing an event', async () => {
    const storage = new MatchLogStorage({
      dbName: nextDbName(),
      scheduleFrame: () => undefined,
    });
    const ended: IGameEvent = {
      ...makeEvent('intent-owner', 1),
      type: GameEventType.GameEnded,
      payload: { winner: GameSide.Player, reason: 'concede' },
    };
    await expect(
      storage.appendEvent(
        'intent-owner',
        ended,
        createPendingOutcomePublication('another-match', ended),
      ),
    ).rejects.toThrow('does not match');
    await storage.flushPendingWrites();
    expect(await storage.getEventsForMatch('intent-owner')).toEqual([]);
    storage.close();
  });

  it('creates matchEvents and matches stores with the compound event key during migration', async () => {
    const dbName = nextDbName();
    const legacyDb = await openRawDatabase(dbName, 1, (db) => {
      db.createObjectStore('legacy');
    });
    legacyDb.close();

    const storage = new MatchLogStorage({ dbName, now: () => BASE_TIME });
    await storage.initialize();
    storage.close();

    const db = await openRawDatabase(dbName, MATCH_LOG_DB_VERSION);
    expect(db.objectStoreNames.contains(MATCH_LOG_STORES.MATCH_EVENTS)).toBe(
      true,
    );
    expect(db.objectStoreNames.contains(MATCH_LOG_STORES.MATCHES)).toBe(true);

    const transaction = db.transaction(
      [MATCH_LOG_STORES.MATCH_EVENTS, MATCH_LOG_STORES.MATCHES],
      'readonly',
    );
    expect(
      transaction.objectStore(MATCH_LOG_STORES.MATCH_EVENTS).keyPath,
    ).toEqual(['matchId', 'sequence']);
    expect(transaction.objectStore(MATCH_LOG_STORES.MATCHES).keyPath).toBe(
      'matchId',
    );
    expect(
      transaction
        .objectStore(MATCH_LOG_STORES.MATCH_EVENTS)
        .indexNames.contains('byMatchId'),
    ).toBe(true);
    expect(
      transaction
        .objectStore(MATCH_LOG_STORES.MATCHES)
        .indexNames.contains('byStatus'),
    ).toBe(true);
    db.close();
  });

  it('stores the required record shape and queries each match in ascending sequence order', async () => {
    const dbName = nextDbName();
    const storage = new MatchLogStorage({
      dbName,
      now: () => BASE_TIME,
      scheduleFrame: (callback) => callback(),
    });

    await storage.appendEvent('sess_abc', makeEvent('sess_abc', 2));
    await storage.appendEvent('sess_xyz', makeEvent('sess_xyz', 0));
    await storage.appendEvent('sess_abc', makeEvent('sess_abc', 0));
    await storage.appendEvent('sess_abc', makeEvent('sess_abc', 1));

    const events = await storage.getEventsForMatch('sess_abc');
    expect(events.map((event) => event.sequence)).toEqual([0, 1, 2]);
    expect(events.every((event) => event.gameId === 'sess_abc')).toBe(true);
    expect(await storage.getLastSequence('sess_abc')).toBe(2);
    expect(await storage.getLastSequence('missing')).toBeNull();

    const rawRecord = await getRawRecord<IMatchEventRecord>(
      dbName,
      MATCH_LOG_STORES.MATCH_EVENTS,
      ['sess_abc', 0],
    );
    expect(rawRecord).toEqual({
      matchId: 'sess_abc',
      sequence: 0,
      event: makeEvent('sess_abc', 0),
      savedAt: BASE_TIME,
    });
    storage.close();
  });

  it('batches the appends of one task into one transaction', async () => {
    const dbName = nextDbName();
    const flushes: number[] = [];
    const storage = new MatchLogStorage({
      dbName,
      now: () => BASE_TIME,
      onFlushTransaction: ({ recordCount }) => {
        flushes.push(recordCount);
      },
    });

    const writes = Array.from({ length: 20 }, (_, sequence) =>
      storage.appendEvent('burst-match', makeEvent('burst-match', sequence)),
    );

    expect(flushes).toEqual([]);
    await Promise.all(writes);

    expect(flushes).toEqual([20]);
    expect(await storage.getLastSequence('burst-match')).toBe(19);
    expect(await storage.getEventsForMatch('burst-match')).toHaveLength(20);
    storage.close();
  });

  it('writes an appended event when no further frame is ever drawn', async () => {
    // A hidden tab and a closing page never call the frame callback.
    const originalFrame = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = () => 0;
    const dbName = nextDbName();
    const writer = new MatchLogStorage({ dbName, now: () => BASE_TIME });
    const reader = new MatchLogStorage({ dbName });
    try {
      await writer.initialize();
      const event = makeEvent('hidden-tab', 1);
      void writer.appendEvent('hidden-tab', event);

      expect(await reader.getEventsForMatch('hidden-tab')).toEqual([event]);
    } finally {
      globalThis.requestAnimationFrame = originalFrame;
      writer.close();
      reader.close();
    }
  });

  it('starts writing at once beside a running write, and keeps the order', async () => {
    const flushes: number[] = [];
    const storage = new MatchLogStorage({
      dbName: nextDbName(),
      onFlushTransaction: ({ recordCount }) => {
        flushes.push(recordCount);
      },
    });
    // The page's first save; what follows on that one waits for its mark.
    await storage.appendEvent('first', makeEvent('first', 0));
    flushes.length = 0;

    const writes = [storage.appendEvent('slow', makeEvent('slow', 1))];
    for (let sequence = 2; sequence <= 6; sequence += 1) {
      // Each append is a few microtasks after the last, before the first commits.
      for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
      writes.push(storage.appendEvent('slow', makeEvent('slow', sequence)));
    }
    // Rewrites the first event: the later write has to win.
    const rewrite = { ...makeEvent('slow', 1), turn: 9 };
    for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
    writes.push(storage.appendEvent('slow', rewrite));
    for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
    // All of them are with the database before the first one is stored.
    expect(flushes).toEqual([1, 1, 1, 1, 1, 1, 1]);
    const order: number[] = [];
    writes.forEach((write, index) => void write.then(() => order.push(index)));
    await Promise.all(writes);

    expect(order).toEqual([0, 1, 2, 3, 4, 5, 6]);
    const events = await storage.getEventsForMatch('slow');
    expect(events.map((event) => event.sequence)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(events[0].turn).toBe(9);
    storage.close();
  });

  it('writes everything appended while the database opens, in one transaction', async () => {
    const flushes: number[] = [];
    const storage = new MatchLogStorage({
      dbName: nextDbName(),
      onFlushTransaction: ({ recordCount }) => {
        flushes.push(recordCount);
      },
    });
    const writes = [storage.appendEvent('early', makeEvent('early', 1))];
    for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
    writes.push(storage.appendEvent('early', makeEvent('early', 2)));
    await storage.flushPendingWrites();
    writes.push(storage.appendEvent('early', makeEvent('early', 3)));
    await Promise.all(writes);

    expect(flushes).toEqual([2, 1]);
    expect(await storage.getLastSequence('early')).toBe(3);
    storage.close();
  });

  it('is open after a launch or a reload read, so the next action is in a transaction at once', async () => {
    const dbName = nextDbName();
    const flushes: number[] = [];
    const openLog = () =>
      new MatchLogStorage({
        dbName,
        onFlushTransaction: ({ recordCount }) => {
          flushes.push(recordCount);
        },
      });
    /** Appends one event, then waits only the microtask a closing page leaves. */
    const act = async (storage: MatchLogStorage, sequence: number) => {
      flushes.length = 0;
      const write = storage.appendEvent('ready', makeEvent('ready', sequence));
      await Promise.resolve();
      const atOnce = [...flushes];
      await write;
      return atOnce;
    };

    // The control: a log nothing has opened holds the event in memory.
    const unopened = openLog();
    expect(await act(unopened, 0)).toEqual([]);
    unopened.close();

    const launched = openLog();
    await persistInteractiveLaunchRecoveryLog(
      {
        id: 'ready',
        events: [makeEvent('ready', 1)],
        currentState: { status: GameStatus.Active },
      } as unknown as IGameSession,
      launched,
    );
    expect(await act(launched, 2)).toEqual([1]);
    launched.close();

    const reloaded = openLog();
    await reloaded.getEventsForMatch('ready');
    expect(await act(reloaded, 3)).toEqual([1]);
    reloaded.close();
  });

  it('upserts metadata while preserving peer ids across activity updates', async () => {
    const dbName = nextDbName();
    let now = BASE_TIME;
    const storage = new MatchLogStorage({
      dbName,
      now: () => now,
      scheduleFrame: (callback) => callback(),
    });

    await storage.upsertMatchMetadata({
      matchId: 'meta-match',
      hostPeerId: 'host-peer',
      guestPeerId: 'guest-peer',
    });

    now = '2026-04-30T00:01:00.000Z';
    await storage.appendEvent('meta-match', makeEvent('meta-match', 0));

    expect(await storage.getMatchMetadata('meta-match')).toEqual({
      matchId: 'meta-match',
      hostPeerId: 'host-peer',
      guestPeerId: 'guest-peer',
      status: 'active',
      lastActivity: '2026-04-30T00:01:00.000Z',
    });
    storage.close();
  });

  it('marks completed matches without dropping metadata fields', async () => {
    const dbName = nextDbName();
    const storage = new MatchLogStorage({
      dbName,
      now: () => BASE_TIME,
      scheduleFrame: (callback) => callback(),
    });

    await storage.upsertMatchMetadata({
      matchId: 'completed-match',
      hostPeerId: 'host-peer',
      guestPeerId: null,
    });

    const completed = await storage.markMatchCompleted(
      'completed-match',
      '2026-04-30T00:02:00.000Z',
    );

    expect(completed).toEqual({
      matchId: 'completed-match',
      hostPeerId: 'host-peer',
      guestPeerId: null,
      status: 'completed',
      lastActivity: '2026-04-30T00:02:00.000Z',
    });
    expect(await storage.getMatchMetadata('completed-match')).toEqual(
      completed,
    );
    storage.close();
  });

  it('rejects with an explicit unavailable error when IndexedDB is absent', async () => {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: undefined,
      writable: true,
      configurable: true,
    });
    const storage = new MatchLogStorage({
      dbName: nextDbName(),
      now: () => BASE_TIME,
    });

    await expect(
      storage.appendEvent('offline-match', makeEvent('offline-match', 0)),
    ).rejects.toThrow(MatchLogStorageUnavailableError);
  });
});

describe('a connection that the browser drops', () => {
  /** A log with an open connection, and a list of every one it opens. */
  async function openLog() {
    const factory = new IDBFactory();
    const connections: IDBDatabase[] = [];
    const open = factory.open.bind(factory);
    factory.open = (...args) => {
      const request = open(...args);
      request.addEventListener('success', () => {
        connections.push(request.result);
      });
      return request;
    };
    const storage = new MatchLogStorage({ indexedDB: factory });
    await storage.initialize();
    const save = (matchId: string, sequence: number) =>
      storage.appendEvent(matchId, makeEvent(matchId, sequence));
    const saved = async (matchId: string) =>
      (await storage.getEventsForMatch(matchId)).map((event) => event.sequence);
    /** Deletes the database as another tab does; fails if this one holds it up. */
    const deleteElsewhere = () =>
      new Promise((resolve, reject) => {
        const request = factory.deleteDatabase(MATCH_LOG_DB_NAME);
        request.onsuccess = resolve;
        request.onblocked = () => {
          connections.forEach((db) => db.close());
          reject(new Error('A connection was left open'));
        };
      });
    return { storage, connections, save, saved, deleteElsewhere };
  }

  /** Ends a connection as the browser does; resolves after its `close` event. */
  function drop(db: IDBDatabase): Promise<void> {
    return new Promise((resolve) => {
      db.addEventListener('close', () => resolve());
      forceCloseDatabase(db as never);
    });
  }

  it('is replaced at the next use, and the battle goes on being saved', async () => {
    const { connections, save, saved } = await openLog();
    await save('battle', 0);
    await drop(connections[0]);
    // Losing it opens nothing by itself.
    expect(connections).toHaveLength(1);

    await save('battle', 1);
    await Promise.all([save('battle', 2), save('battle', 3)]);
    expect(await saved('battle')).toEqual([0, 1, 2, 3]);
    expect(connections).toHaveLength(2);

    await drop(connections[1]);
    expect(await saved('battle')).toEqual([0, 1, 2, 3]);
    await save('battle', 4);
    expect(await saved('battle')).toEqual([0, 1, 2, 3, 4]);
    expect(connections).toHaveLength(3);
  });

  it('leaves the connection in use alone when its end is told late', async () => {
    const { storage, connections, save, saved } = await openLog();
    // The write that still runs holds the event back.
    const running = save('battle', 0);
    await Promise.resolve();
    const told = drop(connections[0]);
    storage.close();
    await storage.initialize();
    expect(connections).toHaveLength(2);
    let late = false;
    void told.then(() => (late = true));
    await Promise.resolve();
    expect(late).toBe(false);

    await Promise.all([running, told]);
    await save('battle', 1);
    expect(await saved('battle')).toEqual([0, 1]);
    expect(connections).toHaveLength(2);
  });

  it('refuses the rest of a battle whose start was cleared, and saves a new one', async () => {
    const { storage, connections, save, saved, deleteElsewhere } =
      await openLog();
    await Promise.all([save('cleared', 0), save('cleared', 1)]);
    await drop(connections[0]);
    await deleteElsewhere();

    await expect(save('cleared', 2)).rejects.toThrow('no longer stored');
    await expect(save('cleared', 3)).rejects.toThrow('no longer stored');
    expect(await saved('cleared')).toEqual([]);
    expect(await storage.getActiveMatches()).toEqual([]);

    await Promise.all([save('new', 0), save('new', 1)]);
    await save('new', 2);
    expect(await saved('new')).toEqual([0, 1, 2]);
  });

  it('leaves no gap where a save was lost with the connection', async () => {
    const { connections, save, saved } = await openLog();
    const running = save('battle', 0);
    await Promise.resolve();
    const told = drop(connections[0]);
    await expect(save('battle', 1)).rejects.toThrow('Failed to persist');
    await Promise.all([running, told]);

    await expect(save('battle', 2)).rejects.toThrow('no longer stored');
    expect(await saved('battle')).toEqual([0]);
  });

  it('counts as lost when another tab deletes the database', async () => {
    const { storage, connections, save, saved, deleteElsewhere } =
      await openLog();
    await Promise.all([save('deleted', 0), save('deleted', 1)]);
    // This tab gets a `versionchange` event, and no `close`.
    await deleteElsewhere();

    await expect(save('deleted', 2)).rejects.toThrow('no longer stored');
    await expect(save('deleted', 3)).rejects.toThrow('no longer stored');
    expect(await saved('deleted')).toEqual([]);
    expect(await storage.getActiveMatches()).toEqual([]);

    await Promise.all([save('new', 0), save('new', 1)]);
    await save('new', 2);
    expect(await saved('new')).toEqual([0, 1, 2]);
    expect(connections).toHaveLength(2);
  });

  it('ends an older connection alone when only that one has to make way', async () => {
    const { storage, connections, save, saved, deleteElsewhere } =
      await openLog();
    storage.close();
    // Closed while it opens: the first of these is still open beside the second.
    const older = storage.initialize();
    storage.close();
    await Promise.all([older, storage.initialize()]);
    expect(connections).toHaveLength(3);
    await save('battle', 0);

    connections[1].onversionchange?.({} as IDBVersionChangeEvent);
    await save('battle', 1);
    expect(await saved('battle')).toEqual([0, 1]);
    expect(connections).toHaveLength(3);
    expect(() =>
      connections[1].transaction(MATCH_LOG_STORES.MATCHES),
    ).toThrow();

    // Nothing is left open that would hold up another tab.
    await deleteElsewhere();
  });

  it('remembers a loss that is told after the next connection is in use', async () => {
    const { storage, connections, save, saved } = await openLog();
    const running = save('battle', 0);
    await Promise.resolve();
    const told = drop(connections[0]);
    await expect(save('battle', 1)).rejects.toThrow('Failed to persist');
    storage.close();
    await storage.initialize();
    await Promise.all([running, told]);

    await expect(save('battle', 2)).rejects.toThrow('no longer stored');
    expect(await saved('battle')).toEqual([0]);
    expect(connections).toHaveLength(2);
  });

  it('is not taken for lost after an explicit close', async () => {
    const { storage, connections, save, saved } = await openLog();
    await save('battle', 0);
    storage.close();
    await new Promise((resolve) => setTimeout(resolve, 5));
    expect(connections).toHaveLength(1);

    // The next use opens again, and nothing is checked: only a loss does that.
    await save('later', 5);
    expect(await saved('later')).toEqual([5]);
    expect(await saved('battle')).toEqual([0]);
    expect(connections).toHaveLength(2);
  });
});

describe('one battle played on in two tabs', () => {
  /** Two tabs that both hold the battle's first two events. */
  async function openTabs() {
    const indexedDB = new IDBFactory();
    const tab = (name: string) => {
      const storage = new MatchLogStorage({ indexedDB });
      const event = (sequence: number): IGameEvent => ({
        ...makeEvent('battle', sequence),
        id: sequence < 2 ? `start-${sequence}` : `${name}-${sequence}`,
      });
      const save = (sequence: number) =>
        storage.appendEvent('battle', event(sequence));
      return { storage, event, save };
    };
    const tabs = { first: tab('first'), second: tab('second') };
    await Promise.all([tabs.first.save(0), tabs.first.save(1)]);
    await tabs.second.storage.initialize();
    const tape = async () =>
      (await tab('reader').storage.getEventsForMatch('battle')).map(
        ({ id }) => id,
      );
    const marks = () =>
      new Promise<number>((resolve) => {
        const { db } = tabs.first.storage as unknown as { db: IDBDatabase };
        const request = db
          .transaction(MATCH_LOG_STORES.MATCH_EVENTS, 'readwrite')
          .objectStore(MATCH_LOG_STORES.MATCH_EVENTS)
          .count(IDBKeyRange.bound(['saving:'], ['saving:\uffff']));
        request.onsuccess = () => resolve(request.result);
      });
    return { ...tabs, tab, tape, marks };
  }

  /** Lets the queued events go to the database as a batch of their own. */
  const nextBatch = async () => {
    for (let tick = 0; tick < 4; tick += 1) await Promise.resolve();
  };

  it('keeps the one that saved first, and refuses the other', async () => {
    const { first, second, tape } = await openTabs();
    await first.save(2);

    const late = await Promise.allSettled([second.save(2), second.save(3)]);
    expect(late.map(({ status }) => status)).toEqual(['rejected', 'rejected']);
    await first.save(3);
    await expect(second.save(3)).rejects.toThrow('Another tab');
    await first.save(4);
    expect(await tape()).toEqual([
      'start-0',
      'start-1',
      'first-2',
      'first-3',
      'first-4',
    ]);
  });

  it('takes back what the refused tab had already sent after it', async () => {
    const { first, second, tape } = await openTabs();
    await first.save(2);

    const refused = second.save(2);
    await nextBatch();
    const sent = second.save(3);
    await nextBatch();
    const ended = {
      ...second.event(4),
      type: GameEventType.GameEnded,
      payload: { winner: GameSide.Player, reason: 'destruction' },
    } as IGameEvent;
    const ending = second.storage.appendEvent(
      'battle',
      ended,
      createPendingOutcomePublication('battle', ended),
    );
    const results = await Promise.allSettled([refused, sent, ending]);
    expect(
      results.map((result) => 'reason' in result && result.reason.name),
    ).toEqual(Array(3).fill('MatchLogTakenError'));

    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2']);
    expect(
      await first.storage.getOutcomePublication('battle', ended.id),
    ).toBeUndefined();
    await first.save(3);
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2', 'first-3']);
  });

  /** Two saves in a row, the second while the first still runs, then no page. */
  const saveTwiceAndClose = async (
    { storage, save }: Awaited<ReturnType<typeof openTabs>>['second'],
    from: number,
  ) => {
    const { db } = storage as unknown as { db: IDBDatabase };
    const writes = [save(from)];
    await nextBatch();
    writes.push(save(from + 1));
    await nextBatch();
    // A closed page sends nothing more, whatever it would have done next.
    const transaction = jest.spyOn(db, 'transaction').mockImplementation(() => {
      throw new Error('The page is closed');
    });
    const results = await Promise.allSettled(writes);
    transaction.mockRestore();
    return results.map(({ status }) => status);
  };

  it('stores nothing after a refused save, also when the tab is closed at once', async () => {
    const { first, second, tape } = await openTabs();
    await first.save(2);

    expect(await saveTwiceAndClose(second, 2)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2']);
    await first.save(3);
    const both = ['start-0', 'start-1', 'first-2', 'first-3'];
    expect(await tape()).toEqual(both);

    // Also in the middle of its own saves, when it needs no new mark.
    await second.storage.getEventsForMatch('battle');
    await second.save(4);
    await first.save(5);
    expect(await saveTwiceAndClose(second, 5)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(await tape()).toEqual([...both, 'second-4', 'first-5']);
  });

  it('stores both of two quick saves when the tab is closed at once', async () => {
    const { second, tape, marks } = await openTabs();
    await second.save(2);
    expect(await saveTwiceAndClose(second, 3)).toEqual([
      'fulfilled',
      'fulfilled',
    ]);
    // The other tab's next save has one, and so has this one's.
    expect(await marks()).toBe(2);
    expect(await tape()).toEqual([
      'start-0',
      'start-1',
      'second-2',
      'second-3',
      'second-4',
    ]);
  });

  it('stores the first of its first two saves when it is closed before it knows of its mark', async () => {
    const { second, tape } = await openTabs();
    expect(await saveTwiceAndClose(second, 2)).toEqual([
      'fulfilled',
      'rejected',
    ]);
    expect(await tape()).toEqual(['start-0', 'start-1', 'second-2']);
  });

  it('stores both of its first two saves when it is closed at once after it loaded the battle', async () => {
    const { second, tape } = await openTabs();
    await second.storage.getEventsForMatch('battle');
    expect(await saveTwiceAndClose(second, 2)).toEqual([
      'fulfilled',
      'fulfilled',
    ]);
    expect(await tape()).toEqual([
      'start-0',
      'start-1',
      'second-2',
      'second-3',
    ]);
  });

  it('stores nothing after its first save, refused at once after it loaded the battle', async () => {
    const { first, second, tape } = await openTabs();
    await second.storage.getEventsForMatch('battle');
    await first.save(2);
    expect(await saveTwiceAndClose(second, 2)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2']);
  });

  it('uses the mark of loading the battle for its first save only', async () => {
    const { first, second, tape } = await openTabs();
    await second.storage.getEventsForMatch('battle');
    await second.save(2);
    await first.save(3);
    expect(await saveTwiceAndClose(second, 3)).toEqual([
      'rejected',
      'rejected',
    ]);
    expect(await tape()).toEqual(['start-0', 'start-1', 'second-2', 'first-3']);
  });

  it('counts on no mark that could not be stored when it loaded the battle', async () => {
    const { first, second, tape } = await openTabs();
    // Its mark, then the other tab's save, then the mark it makes instead.
    const commits = failCommits(true, false, true);
    const loaded = await second.storage.getEventsForMatch('battle');
    expect(loaded).toHaveLength(2);
    await first.save(2);
    const writes = [second.save(2)];
    await nextBatch();
    writes.push(second.save(3));
    const results = await Promise.allSettled(writes);
    commits.mockRestore();
    expect(results.map(({ status }) => status)).toEqual(
      Array(2).fill('rejected'),
    );
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2']);
  });

  it('leaves no mark for loading a battle that is over', async () => {
    const { first, tab, marks } = await openTabs();
    const ended = {
      ...first.event(2),
      type: GameEventType.GameEnded,
      payload: { winner: GameSide.Player, reason: 'destruction' },
    } as IGameEvent;
    await first.storage.appendEvent('battle', ended);
    const before = await marks();
    await tab('reader').storage.getEventsForMatch('battle');
    expect(await marks()).toBe(before);
  });

  /** The disk takes the next transactions or not: a mark, then its save. */
  const failCommits = (...fail: readonly boolean[]) => {
    const { commit } = IDBTransaction.prototype;
    const left = [...fail];
    return jest
      .spyOn(IDBTransaction.prototype, 'commit')
      .mockImplementation(function (this: IDBTransaction) {
        if (left.shift()) this.abort();
        else commit.call(this);
      });
  };

  it.each([
    ['is refused, and its mark could not be stored', true, false],
    ['fails, and its mark too', true, true],
    ['fails, but not its mark', false, true],
  ])(
    'stores nothing after a first save that %s',
    async (_, markFails, saveFails) => {
      const { first, second, tape } = await openTabs();
      if (!saveFails) await first.save(2);
      const before = await tape();
      const commits = failCommits(markFails, saveFails);
      const writes = [];
      for (const sequence of [2, 3, 4]) {
        writes.push(second.save(sequence));
        await nextBatch();
      }
      const results = await Promise.allSettled(writes);
      commits.mockRestore();
      expect(results.map(({ status }) => status)).toEqual(
        Array(3).fill('rejected'),
      );
      expect(await tape()).toEqual(before);
    },
  );

  it('stores what follows, in order, when only the mark could not be stored', async () => {
    const { second, tape } = await openTabs();
    const commits = failCommits(true);
    const writes = [];
    for (const sequence of [2, 3, 4]) {
      writes.push(second.save(sequence));
      await nextBatch();
    }
    await Promise.all(writes);
    commits.mockRestore();
    expect(await tape()).toEqual([
      'start-0',
      'start-1',
      'second-2',
      'second-3',
      'second-4',
    ]);
  });

  it('stores nothing of two battles together when one was refused and its mark could not be stored', async () => {
    const { first, second, tape } = await openTabs();
    const other = (sequence: number) =>
      second.storage.appendEvent('other', makeEvent('other', sequence));
    const theirs = { ...makeEvent('other', 0), id: 'first-0' };
    await first.storage.appendEvent('other', theirs);
    const commits = failCommits(false, false, true);
    const writes = [second.save(2)];
    await nextBatch();
    writes.push(other(0));
    await nextBatch();
    writes.push(second.save(3), other(1));
    const results = await Promise.allSettled(writes);
    commits.mockRestore();
    expect(results.map(({ status }) => status)).toEqual([
      'fulfilled',
      ...Array(3).fill('rejected'),
    ]);
    expect(await tape()).toEqual(['start-0', 'start-1', 'second-2']);
    expect(await first.storage.getLastSequence('other')).toBe(0);
  });

  it('loads a battle with the saves that this page has not sent yet', async () => {
    const { second } = await openTabs();
    const writes = [];
    for (const sequence of [2, 3]) {
      writes.push(second.save(sequence));
      await nextBatch();
    }
    const loaded = await second.storage.getEventsForMatch('battle');
    await Promise.all(writes);
    expect(loaded.map(({ id }) => id)).toEqual([
      'start-0',
      'start-1',
      'second-2',
      'second-3',
    ]);
  });

  it('goes on from the log when it was loaded again during a refused save', async () => {
    const { first, second, tape } = await openTabs();
    await first.save(2);
    const refused = Promise.allSettled([second.save(2)]);
    await nextBatch();
    const again = await second.storage.getEventsForMatch('battle');
    expect(again.map(({ id }) => id)).toEqual([
      'start-0',
      'start-1',
      'first-2',
    ]);
    expect((await refused)[0].status).toBe('rejected');
    await second.save(3);
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2', 'second-3']);
  });

  it('stays refused until the tab loads the battle again', async () => {
    const { first, second, tape } = await openTabs();
    await first.save(2);
    await expect(second.save(2)).rejects.toThrow('Another tab');
    // The place after it is free, and still nothing may follow there.
    await expect(second.save(3)).rejects.toThrow('Another tab');

    await second.storage.getEventsForMatch('battle');
    await second.save(3);
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2', 'second-3']);
  });

  it('stores a new event sent right after events that the log had already', async () => {
    const { first, tape } = await openTabs();
    const again = first.save(1);
    await nextBatch();
    const next = first.save(2);
    await Promise.all([again, next]);
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2']);
  });

  it('keeps one mark for each tab, and removes those of closed tabs once they are old', async () => {
    const { first, second, tab, tape, marks } = await openTabs();
    for (const sequence of [2, 3, 4]) await first.save(sequence);
    expect(await marks()).toBe(1);
    await expect(second.save(2)).rejects.toThrow('Another tab');
    expect(await marks()).toBe(1);

    await second.storage.getEventsForMatch('battle');
    await saveTwiceAndClose(second, 2);
    expect(await marks()).toBe(2);
    /** Opens another tab, and lets what it does at its start end. */
    const openAnother = async () => {
      const { storage } = tab('another');
      await storage.getEventsForMatch('battle');
      await storage.getEventsForMatch('battle');
    };
    await openAnother();
    // It may go on with the battle it loaded, so it has one too.
    expect(await marks()).toBe(3);

    const later = Date.now() + 90_000_000;
    const clock = jest.spyOn(Date, 'now').mockReturnValue(later);
    await openAnother();
    expect(await marks()).toBe(1);
    // The first tab was open all the time, and does not count on its old mark.
    const { db } = first.storage as unknown as { db: IDBDatabase };
    const transactions = jest.spyOn(db, 'transaction');
    await first.save(5);
    expect(
      transactions.mock.calls.filter(([, mode]) => mode === 'readwrite'),
    ).toHaveLength(3);
    transactions.mockClear();
    await first.save(6);
    // Its events and the match's last activity; the mark was there.
    expect(transactions).toHaveBeenCalledTimes(2);
    clock.mockRestore();
    expect(await tape()).toEqual([
      'start-0',
      'start-1',
      'first-2',
      'first-3',
      'first-4',
      'first-5',
      'first-6',
    ]);
  });

  it('does not let one battle wait for or fail with another', async () => {
    const { first, second, tape } = await openTabs();
    await first.save(2);
    const refused = second.save(2);
    await nextBatch();
    const other = second.storage.appendEvent('other', makeEvent('other', 0));
    await nextBatch();
    const next = second.storage.appendEvent('other', makeEvent('other', 1));
    await expect(refused).rejects.toThrow('Another tab');
    await Promise.all([other, next]);
    await second.storage.appendEvent('other', makeEvent('other', 2));
    expect(await second.storage.getLastSequence('other')).toBe(2);
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2']);
  });

  it('refuses what follows in each of two battles that another tab went on with', async () => {
    const { first, second, tape } = await openTabs();
    const other = (name: string, sequence: number) => ({
      ...makeEvent('other', sequence),
      id: `${name}-${sequence}`,
    });
    await first.save(2);
    await first.storage.appendEvent('other', other('first', 0));
    const writes = [second.save(2)];
    await nextBatch();
    for (const sequence of [0, 1]) {
      const event = other('second', sequence);
      writes.push(second.storage.appendEvent('other', event));
      await nextBatch();
    }
    const results = await Promise.allSettled(writes);
    expect(results.map(({ status }) => status)).toEqual(
      Array(3).fill('rejected'),
    );
    expect(await first.storage.getLastSequence('other')).toBe(0);
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2']);
  });

  it('refuses a battle that shared a save with a refused one', async () => {
    const { first, second } = await openTabs();
    const other = (sequence: number) =>
      second.storage.appendEvent('other', makeEvent('other', sequence));
    await first.save(2);
    const writes = [second.save(2)];
    await nextBatch();
    writes.push(second.save(3), other(0));
    await nextBatch();
    writes.push(other(1));
    const results = await Promise.allSettled(writes);
    expect(results.map(({ status }) => status)).toEqual(
      Array(4).fill('rejected'),
    );
    // Its second event must not be there without its first.
    expect(await first.storage.getLastSequence('other')).toBeNull();
  });

  it('refuses a third save after two that were refused, before the page hears of either', async () => {
    const { first, second, tape } = await openTabs();
    await first.save(2);
    const writes = [];
    for (const sequence of [2, 3, 4, 5]) {
      writes.push(second.save(sequence));
      await nextBatch();
    }
    const results = await Promise.allSettled(writes);
    expect(results.map(({ status }) => status)).toEqual(
      Array(4).fill('rejected'),
    );
    expect(await tape()).toEqual(['start-0', 'start-1', 'first-2']);
  });

  it('accepts the same events from both, as a repeated launch sends them', async () => {
    const { first, second, tape } = await openTabs();
    await Promise.all([second.save(0), second.save(1), second.save(2)]);
    await first.storage.appendEvent('battle', second.event(2));
    expect(await tape()).toEqual(['start-0', 'start-1', 'second-2']);
  });
});

/** Substitute the original malformed raw row at IndexedDB's actual write. */
function injectRawInvalidSequence(matchId: string, queuedSequence: number) {
  const add = IDBObjectStore.prototype.add;
  return jest
    .spyOn(IDBObjectStore.prototype, 'add')
    .mockImplementation(function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      const record = value as Partial<IMatchEventRecord> | null;
      if (
        this.name === MATCH_LOG_STORES.MATCH_EVENTS &&
        record?.matchId === matchId &&
        record.sequence === queuedSequence
      ) {
        return add.call(
          this,
          {
            ...record,
            sequence: Number.NaN,
            event: makeEvent(matchId, Number.NaN),
          },
          key,
        );
      }
      return add.call(this, value, key);
    });
}
