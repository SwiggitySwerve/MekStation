import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';

import type { ILegacyCombatStateQuarantineRecord } from '@/types/campaign/LegacyCombatStateMigration';

import { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_DB_VERSION,
  MATCH_LOG_STORES,
} from '@/lib/p2p/matchLogStorageSchema';
import {
  getIndexedDBService,
  resetIndexedDBService,
  STORES,
} from '@/services/persistence/IndexedDBService';
import { createIndexedDbLegacyCombatStateQuarantineStore } from '@/services/persistence/legacyCombatStateQuarantineStore';
import {
  GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import {
  advancePhase,
  createGameSession,
  startGame,
} from '@/utils/gameplay/gameSession';

import {
  BrowserRecordCategory,
  BrowserRefusalCode,
  captureBrowserStores,
  countSnapshotRecords,
  decodeStructuredValue,
  DEFAULT_BROWSER_DATABASES,
  MEKSTATION_BROWSER_DB_NAME,
  MEKSTATION_BROWSER_DB_VERSION,
  parseBrowserSnapshot,
  reconcileBrowserStores,
  ReconciliationDifferenceKind,
  serializeBrowserSnapshot,
  stageBrowserStores,
  type IBrowserStoreSnapshot,
} from '..';
/**
 * Phase 5 browser-store rehearsal on generated copies only: fake-indexeddb
 * factories and in-memory Storage objects. No real profile is touched.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5: rehearse conversion on copies)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { memoryStorage, type ITestStorage } from './memoryStorage';

// jsdom lacks structuredClone; v8 serialization is a faithful one (it keeps
// -0, undefined and Dates), unlike the JSON stand-in some suites use.
if (typeof globalThis.structuredClone === 'undefined') {
  Object.defineProperty(globalThis, 'structuredClone', {
    value: <T>(value: T): T => deserialize(serialize(value)) as T,
    configurable: true,
    writable: true,
  });
}

// MatchLogStorage builds key ranges from the global constructor.
Object.defineProperty(globalThis, 'IDBKeyRange', {
  value: IDBKeyRange,
  configurable: true,
  writable: true,
});

const MATCH_ID = 'match-rehearsal';
const COPY_NAMES = {
  [MEKSTATION_BROWSER_DB_NAME]: 'rehearsal-copy-mekstation',
  [MATCH_LOG_DB_NAME]: 'rehearsal-copy-match-log',
};

function sourceLocalStorage(): ITestStorage {
  const envelope = (state: unknown, version?: number) =>
    JSON.stringify(version === undefined ? { state } : { state, version });
  return memoryStorage({
    'campaign-store': envelope(
      { cachedCampaignKey: null, pendingWrite: { campaignId: 'c1' } },
      0,
    ),
    'campaign-c1': envelope({
      id: 'c1',
      schemaVersion: 1,
      pendingBattleOutcomes: [{ matchId: MATCH_ID }],
    }),
    'campaign-c1.lifecycle': JSON.stringify({
      stamp: 7,
      campaignId: 'c1',
      value: '{}',
    }),
    'missions-c1': envelope({ missions: [['m1', { id: 'm1' }]] }, 0),
    'forces-c1': envelope({ forces: [] }, 0),
    'campaign-roster-store': envelope({ pilots: [{ id: 'p1' }], units: [] }, 1),
    'mekstation-awards': envelope({ pilotAwards: { p1: ['award-1'] } }, 0),
    'megamek-unit-draft-7': envelope({ id: 'draft-7', isModified: true }, 0),
    'megamek-tab-manager': envelope({ tabs: [] }, 0),
    'mekstation-quick-game': envelope({ game: null }, 0),
    'mekstation-appearance': 'not json at all',
  });
}

function gameEvents(): readonly IGameEvent[] {
  let session = createGameSession(
    {
      mapRadius: 7,
      turnLimit: 30,
      victoryConditions: ['elimination'],
      optionalRules: [],
    },
    [
      {
        id: 'u-a',
        name: 'Atlas',
        side: GameSide.Player,
        unitRef: 'atlas-as7-d',
        pilotRef: 'p1',
        gunnery: 4,
        piloting: 5,
      },
      {
        id: 'u-b',
        name: 'Marauder',
        side: GameSide.Opponent,
        unitRef: 'marauder-mad-3r',
        pilotRef: 'p2',
        gunnery: 4,
        piloting: 5,
      },
    ],
    { id: MATCH_ID, createdAt: '2026-12-14T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  while (session.events.length < 6) session = advancePhase(session);
  return session.events;
}

const quarantineRecord = {
  source: 'unapplied-delta',
  campaignId: 'c1',
  sessionUnitId: 'u-a',
  matchId: MATCH_ID,
  delta: { armorRemaining: { CT: -0 }, note: undefined },
  flag: { kind: 'unapplied', sessionUnitId: 'u-a', matchIds: [MATCH_ID] },
} as unknown as ILegacyCombatStateQuarantineRecord;

async function populateSourceDatabases(factory: IDBFactory): Promise<void> {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: factory,
    configurable: true,
    writable: true,
  });
  resetIndexedDBService();
  const service = getIndexedDBService();
  await service.initialize();
  await service.put(STORES.CUSTOM_UNITS, 'custom-locust', {
    id: 'custom-locust',
    version: 2,
    savedAt: new Date(Date.UTC(2026, 0, 2)),
  });
  await service.put(STORES.UNIT_METADATA, 'custom-locust', {
    tags: ['scout'],
    favorite: undefined,
  });
  await service.put(STORES.CUSTOM_FORMULAS, 'eq-variable', {
    equipmentId: 'eq-variable',
    formulas: { weight: 'x/2' },
    createdAt: 1,
    modifiedAt: 2,
  });
  await service.put(STORES.PILOTS, 'p1', { id: 'p1', awards: ['award-1'] });
  await service.put(STORES.CAMPAIGN_UNIT_INSTANCES, 'inst-1', {
    id: 'inst-1',
    designVersion: 2,
    armor: { CT: 9 },
  });
  await service.put(STORES.CAMPAIGN_PILOT_INSTANCES, 'pinst-1', {
    id: 'pinst-1',
    wounds: 1,
  });
  await createIndexedDbLegacyCombatStateQuarantineStore(service).put('c1', [
    quarantineRecord,
  ]);
  service.close();
  resetIndexedDBService();

  const matchLog = new MatchLogStorage({
    indexedDB: factory,
    scheduleFrame: (run) => run(),
    now: () => '2026-12-14T00:00:00.000Z',
  });
  await matchLog.upsertMatchMetadata({
    matchId: MATCH_ID,
    hostPeerId: 'host',
    guestPeerId: null,
    status: 'active',
  });
  await Promise.all(
    gameEvents().map((event) => matchLog.appendEvent(MATCH_ID, event)),
  );
  matchLog.close();
  await rawPut(
    factory,
    MATCH_LOG_DB_NAME,
    MATCH_LOG_STORES.OUTCOME_PUBLICATIONS,
    {
      state: 'pending',
      matchId: MATCH_ID,
      terminalEventId: 'evt-terminal',
      terminalSequence: 99,
      createdAt: '2026-12-14T00:00:00.000Z',
    },
  );
}

function openDb(
  factory: IDBFactory,
  name: string,
  version?: number,
  upgrade?: (db: IDBDatabase) => void,
): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request =
      version === undefined ? factory.open(name) : factory.open(name, version);
    request.onupgradeneeded = () => upgrade?.(request.result);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function rawPut(
  factory: IDBFactory,
  dbName: string,
  store: string,
  value: unknown,
  key?: IDBValidKey,
): Promise<void> {
  const db = await openDb(factory, dbName);
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(store, 'readwrite');
    if (key === undefined) tx.objectStore(store).put(value);
    else tx.objectStore(store).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function databaseNames(factory: IDBFactory): Promise<string[]> {
  return (await factory.databases()).map((db) => db.name ?? '').sort();
}

async function captureOk(handles: {
  localStorage: Storage | null;
  indexedDB: IDBFactory | null;
}): Promise<IBrowserStoreSnapshot> {
  const result = await captureBrowserStores(handles, {
    now: () => '2026-12-14T12:00:00.000Z',
  });
  if (!result.ok) throw new Error(JSON.stringify(result.refusals));
  return result.snapshot;
}

function recordCount(snapshot: IBrowserStoreSnapshot): number {
  return (
    snapshot.localStorage.entries.length +
    snapshot.databases.reduce(
      (sum, db) =>
        sum + db.stores.reduce((s, store) => s + store.records.length, 0),
      0,
    )
  );
}

describe('browser store conversion rehearsal', () => {
  it('pins the mekstation database name, version and stores to the live owner', async () => {
    const factory = new IDBFactory();
    Object.defineProperty(globalThis, 'indexedDB', {
      value: factory,
      configurable: true,
      writable: true,
    });
    resetIndexedDBService();
    await getIndexedDBService().initialize();
    getIndexedDBService().close();
    resetIndexedDBService();
    const db = await openDb(factory, MEKSTATION_BROWSER_DB_NAME);
    const spec = DEFAULT_BROWSER_DATABASES.find(
      (item) => item.name === MEKSTATION_BROWSER_DB_NAME,
    );
    expect(db.version).toBe(MEKSTATION_BROWSER_DB_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(
      Object.keys(spec?.stores ?? {}).sort(),
    );
    db.close();
  });

  it('captures every supported record read-only, with keys, versions, counts and proofs', async () => {
    const factory = new IDBFactory();
    await populateSourceDatabases(factory);
    const local = sourceLocalStorage();
    const namesBefore = await databaseNames(factory);

    const snapshot = await captureOk({
      localStorage: local,
      indexedDB: factory,
    });

    expect(await databaseNames(factory)).toEqual(namesBefore);
    expect(local.length).toBe(11);
    const byKey = new Map(
      snapshot.localStorage.entries.map((entry) => [entry.key, entry]),
    );
    expect(byKey.get('campaign-c1')).toMatchObject({
      category: BrowserRecordCategory.CampaignRecord,
      schemaVersion: 1,
      envelopeVersion: null,
    });
    expect(byKey.get('campaign-c1.lifecycle')).toMatchObject({
      category: BrowserRecordCategory.CampaignRecord,
      lifecycleSlot: true,
    });
    expect(byKey.get('campaign-store')?.category).toBe(
      BrowserRecordCategory.CampaignIndex,
    );
    expect(byKey.get('campaign-roster-store')).toMatchObject({
      category: BrowserRecordCategory.Roster,
      envelopeVersion: 1,
    });
    expect(byKey.get('mekstation-awards')).toMatchObject({
      category: BrowserRecordCategory.Awards,
      envelopeVersion: 0,
    });
    expect(byKey.get('megamek-unit-draft-7')?.category).toBe(
      BrowserRecordCategory.UnitDraft,
    );
    expect(byKey.get('mekstation-appearance')).toMatchObject({
      category: BrowserRecordCategory.Other,
      value: 'not json at all',
    });

    const versions = Object.fromEntries(
      snapshot.databases.map((db) => [db.name, db.version]),
    );
    expect(versions).toEqual({
      [MEKSTATION_BROWSER_DB_NAME]: 5,
      [MATCH_LOG_DB_NAME]: MATCH_LOG_DB_VERSION,
    });
    const counts = Object.fromEntries(
      countSnapshotRecords(snapshot).map((item) => [item.location, item.count]),
    );
    expect(counts).toMatchObject({
      [`${MEKSTATION_BROWSER_DB_NAME}/${STORES.CUSTOM_UNITS}`]: 1,
      [`${MEKSTATION_BROWSER_DB_NAME}/${STORES.UNIT_METADATA}`]: 1,
      [`${MEKSTATION_BROWSER_DB_NAME}/${STORES.CUSTOM_FORMULAS}`]: 1,
      [`${MEKSTATION_BROWSER_DB_NAME}/${STORES.PILOTS}`]: 1,
      [`${MEKSTATION_BROWSER_DB_NAME}/${STORES.CAMPAIGN_UNIT_INSTANCES}`]: 1,
      [`${MEKSTATION_BROWSER_DB_NAME}/${STORES.CAMPAIGN_PILOT_INSTANCES}`]: 1,
      [`${MEKSTATION_BROWSER_DB_NAME}/${STORES.LEGACY_COMBAT_STATE_QUARANTINE}`]: 1,
      [`${MATCH_LOG_DB_NAME}/${MATCH_LOG_STORES.MATCH_EVENTS}`]: 6,
      [`${MATCH_LOG_DB_NAME}/${MATCH_LOG_STORES.MATCHES}`]: 1,
      [`${MATCH_LOG_DB_NAME}/${MATCH_LOG_STORES.OUTCOME_PUBLICATIONS}`]: 1,
    });
    const quarantine = snapshot.databases[0].stores.find(
      (store) => store.name === STORES.LEGACY_COMBAT_STATE_QUARANTINE,
    );
    const [stored] = decodeStructuredValue(
      quarantine?.records[0].value ?? '[]',
    ) as { delta: { armorRemaining: { CT: number } } }[];
    expect(Object.is(stored.delta.armorRemaining.CT, -0)).toBe(true);

    const again = await captureOk({ localStorage: local, indexedDB: factory });
    expect(again.proof).toBe(snapshot.proof);
  });

  it('never creates a database that was absent from the source profile', async () => {
    const factory = new IDBFactory();
    const snapshot = await captureOk({
      localStorage: memoryStorage(),
      indexedDB: factory,
    });
    expect(snapshot.databases.map((db) => db.present)).toEqual([false, false]);
    expect(await databaseNames(factory)).toEqual([]);
  });

  it('restores a verified backup into fresh copies exactly, readable by the live owners, and a repeat is a no-op', async () => {
    const source = new IDBFactory();
    await populateSourceDatabases(source);
    const snapshot = await captureOk({
      localStorage: sourceLocalStorage(),
      indexedDB: source,
    });
    const parsed = parseBrowserSnapshot(serializeBrowserSnapshot(snapshot));
    if (!parsed.ok) throw new Error('backup did not parse');

    const target = new IDBFactory();
    const targetLocal = memoryStorage();
    const staged = await stageBrowserStores(parsed.snapshot, {
      localStorage: targetLocal,
      indexedDB: target,
      databaseNames: COPY_NAMES,
    });
    expect(staged).toMatchObject({
      status: 'staged',
      written: recordCount(snapshot),
      alreadyPresent: 0,
    });
    if (staged.status !== 'staged') return;
    expect(staged.reconciliation).toMatchObject({
      exact: true,
      differences: [],
      actualProof: snapshot.proof,
    });
    expect(staged.reconciliation.actualCounts).toEqual(
      staged.reconciliation.expectedCounts,
    );
    expect(await databaseNames(target)).toEqual(
      Object.values(COPY_NAMES).sort(),
    );

    const sourceLog = new MatchLogStorage({ indexedDB: source });
    const copyLog = new MatchLogStorage({
      indexedDB: target,
      dbName: COPY_NAMES[MATCH_LOG_DB_NAME],
    });
    const original = await sourceLog.getEventRecordsForMatch(MATCH_ID);
    const restored = await copyLog.getEventRecordsForMatch(MATCH_ID);
    expect(restored).toHaveLength(6);
    expect(serialize(restored).equals(serialize(original))).toBe(true);
    expect((await copyLog.getMatchMetadata(MATCH_ID))?.hostPeerId).toBe('host');
    sourceLog.close();
    copyLog.close();

    const repeat = await stageBrowserStores(parsed.snapshot, {
      localStorage: targetLocal,
      indexedDB: target,
      databaseNames: COPY_NAMES,
    });
    expect(repeat).toMatchObject({
      status: 'staged',
      written: 0,
      alreadyPresent: recordCount(snapshot),
    });
  });

  it('names each value changed in a staged copy after staging', async () => {
    const source = new IDBFactory();
    await populateSourceDatabases(source);
    const snapshot = await captureOk({
      localStorage: sourceLocalStorage(),
      indexedDB: source,
    });
    const target = new IDBFactory();
    const targetLocal = memoryStorage();
    await stageBrowserStores(snapshot, {
      localStorage: targetLocal,
      indexedDB: target,
      databaseNames: COPY_NAMES,
    });

    targetLocal.setItem(
      'campaign-c1',
      '{"state":{"id":"c1","schemaVersion":2}}',
    );
    await rawPut(
      target,
      COPY_NAMES[MEKSTATION_BROWSER_DB_NAME],
      STORES.PILOTS,
      { id: 'p1', awards: [] },
      'p1',
    );

    const report = await reconcileBrowserStores(
      snapshot,
      { localStorage: targetLocal, indexedDB: target },
      COPY_NAMES,
    );
    expect(report.exact).toBe(false);
    expect(report.actualProof).not.toBe(snapshot.proof);
    expect(report.differences).toEqual([
      {
        kind: ReconciliationDifferenceKind.Changed,
        location: 'localStorage',
        key: 'campaign-c1',
      },
      {
        kind: ReconciliationDifferenceKind.Changed,
        location: `${MEKSTATION_BROWSER_DB_NAME}/${STORES.PILOTS}`,
        key: '["s","p1"]',
      },
    ]);
    expect(report.actualCounts).toEqual(report.expectedCounts);
  });

  it('resumes after an interruption in IndexedDB or a full localStorage and ends exact', async () => {
    const source = new IDBFactory();
    await populateSourceDatabases(source);
    const snapshot = await captureOk({
      localStorage: sourceLocalStorage(),
      indexedDB: source,
    });
    const target = new IDBFactory();
    const targetLocal = memoryStorage();
    const handles = {
      localStorage: targetLocal,
      indexedDB: target,
      databaseNames: COPY_NAMES,
    };

    targetLocal.failAfterWrites = 4;
    const full = await stageBrowserStores(snapshot, handles);
    expect(full).toMatchObject({ status: 'interrupted', written: 4 });
    expect(String((full as { detail: string }).detail)).toContain(
      'QuotaExceededError',
    );
    targetLocal.failAfterWrites = null;

    const controller = new AbortController();
    let chunks = 0;
    const cancelled = await stageBrowserStores(snapshot, handles, {
      chunkSize: 1,
      signal: controller.signal,
      onChunkCommitted: (progress) => {
        chunks += 1;
        if (progress.location.startsWith(COPY_NAMES[MATCH_LOG_DB_NAME]))
          controller.abort();
      },
    });
    expect(cancelled).toMatchObject({
      status: 'interrupted',
      alreadyPresent: 4,
    });
    expect(chunks).toBeGreaterThan(7);

    const partial = await reconcileBrowserStores(
      snapshot,
      { localStorage: targetLocal, indexedDB: target },
      COPY_NAMES,
    );
    expect(partial.exact).toBe(false);
    expect(partial.differences.length).toBeGreaterThan(0);
    expect(
      partial.differences.every(
        (d) => d.kind === ReconciliationDifferenceKind.Missing,
      ),
    ).toBe(true);

    const resumed = await stageBrowserStores(snapshot, handles);
    expect(resumed.status).toBe('staged');
    if (resumed.status !== 'staged') return;
    expect(resumed.written + resumed.alreadyPresent).toBe(
      recordCount(snapshot),
    );
    expect(resumed.written).toBeGreaterThan(0);
    expect(resumed.reconciliation.exact).toBe(true);
  });
});
