import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { deserialize, serialize } from 'node:v8';

import type { ILegacyCombatStateQuarantineRecord } from '@/types/campaign/LegacyCombatStateMigration';

import {
  createLifecycleAwareStorage,
  getOutdatedTabNotices,
} from '@/lib/campaign/persistence/lifecycleStorage';
import { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import {
  MATCH_LOG_DB_NAME,
  MATCH_LOG_STORES,
} from '@/lib/p2p/matchLogStorageSchema';
import { CAMPAIGN_ROSTER_STORE_VERSION } from '@/services/persistence/browserStoreNames';
import { AWARD_STORE_PERSIST_VERSION } from '@/services/persistence/browserStoreNames';
import {
  getIndexedDBService,
  resetIndexedDBService,
  STORES,
} from '@/services/persistence/IndexedDBService';
import { createIndexedDbLegacyCombatStateQuarantineStore } from '@/services/persistence/legacyCombatStateQuarantineStore';
import { resetCustomUnitService } from '@/services/units/CustomUnitService';
import { LIFECYCLE_RULES_READER_MAX } from '@/types/campaign/ContractLifecycleRules';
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
  BrowserInventoryIssueCode as Issue,
  BrowserInventoryJoinFamily as Family,
  BrowserInventoryKind as Kind,
  BrowserInventoryLinkKind as LinkKind,
  BrowserInventoryStatus as Status,
  BrowserRefusalCode,
  buildBrowserInventory,
  captureBrowserStores,
  computeDesignContentHash,
  MEKSTATION_BROWSER_DB_NAME,
  readBrowserInventorySource,
  type IBrowserInventory,
  type IBrowserInventoryItem,
  type IBrowserStoreSnapshot,
} from '..';
/**
 * Phase 5 semantic browser inventory, proven on generated copies only:
 * fake-indexeddb factories written by the live owners and in-memory Storage
 * objects. No real profile, browser or server is touched.
 *
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5: inventory browser records)
 */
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

const SECRET = 'SECRET-sentinel-zz';
const CAMPAIGN = 'camp-alpha';
const MATCH = 'match-north';
const DESIGN = 'custom-locust';
const MEK = MEKSTATION_BROWSER_DB_NAME;

const envelope = (state: unknown, version?: number): string =>
  JSON.stringify(version === undefined ? { state } : { state, version });

function campaignBody(overrides: Record<string, unknown> = {}) {
  return {
    id: CAMPAIGN,
    name: `Alpha ${SECRET}`,
    pendingBattleOutcomes: [{ matchId: MATCH, contractId: null }],
    processedBattleIds: ['match-old'],
    coopSession: { grantToken: SECRET },
    ...overrides,
  };
}

function rosterState(overrides: Record<string, unknown> = {}) {
  return {
    campaignId: CAMPAIGN,
    pilots: [{ pilotId: 'pilot-kay', name: SECRET }],
    units: [
      {
        unitId: 'roster-unit-1',
        unitRef: DESIGN,
        unitSource: 'custom',
        sourceVersion: 1,
        pilotId: 'pilot-kay',
        unitName: 'Locust',
        chassisVariant: 'LCT-1V',
      },
      {
        unitId: 'roster-unit-2',
        unitRef: 'atlas-as7-d',
        unitName: 'Atlas',
        chassisVariant: 'AS7-D',
      },
    ],
    missions: [],
    activeMissionId: null,
    missionCount: 0,
    ...overrides,
  };
}

function healthyLocal(): Record<string, string> {
  return {
    'campaign-store': envelope({
      campaign: campaignBody(),
      activityLog: [],
      cachedCampaignKey: null,
      pendingWrite: { campaignId: CAMPAIGN, baseVersion: 3, editSeq: 1 },
    }),
    [`campaign-${CAMPAIGN}`]: envelope(campaignBody()),
    [`missions-${CAMPAIGN}`]: envelope({ missions: [], scenarios: [] }, 0),
    [`forces-${CAMPAIGN}`]: envelope({ forces: [] }, 0),
    'campaign-roster-store': envelope(
      rosterState(),
      CAMPAIGN_ROSTER_STORE_VERSION,
    ),
    'mekstation-awards': envelope({}, AWARD_STORE_PERSIST_VERSION),
    'megamek-unit-draft-tab': envelope({ isModified: true }, 0),
    'megamek-tab-manager': envelope({ tabs: [] }, 0),
    'mekstation-appearance': 'plain text',
  };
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
    { id: MATCH, createdAt: '2026-12-14T00:00:00.000Z' },
  );
  session = startGame(session, GameSide.Player);
  while (session.events.length < 6) session = advancePhase(session);
  return session.events;
}

const design = {
  chassis: 'Locust',
  variant: `LCT-1V ${SECRET}`,
  tonnage: 20,
  unitType: 'BattleMech',
  armor: { type: 'Standard', allocation: { CT: 9 } },
  savedAt: new Date(Date.UTC(2026, 0, 2)),
};

function openDb(factory: IDBFactory, name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = factory.open(name);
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

async function populate(factory: IDBFactory): Promise<void> {
  Object.defineProperty(globalThis, 'indexedDB', {
    value: factory,
    configurable: true,
    writable: true,
  });
  resetIndexedDBService();
  const service = getIndexedDBService();
  await service.initialize();
  await service.put(STORES.CUSTOM_UNITS, DESIGN, { ...design, id: DESIGN });
  await service.put(STORES.UNIT_METADATA, DESIGN, { tags: ['scout'] });
  await service.put(STORES.CUSTOM_FORMULAS, 'eq-var', {
    equipmentId: 'eq-var',
    formulas: { weight: 'x/2' },
    createdAt: 1,
    modifiedAt: 2,
  });
  await service.put(STORES.PILOTS, 'pilot-kay', { id: 'pilot-kay' });
  await service.put(STORES.CAMPAIGN_UNIT_INSTANCES, 'inst-1', {
    id: 'inst-1',
    campaignId: CAMPAIGN,
  });
  await service.put(STORES.CAMPAIGN_PILOT_INSTANCES, 'pinst-1', {
    id: 'pinst-1',
  });
  await createIndexedDbLegacyCombatStateQuarantineStore(service).put(CAMPAIGN, [
    {
      source: 'unapplied-delta',
      campaignId: CAMPAIGN,
      sessionUnitId: 'u-a',
      matchId: MATCH,
      delta: { armorRemaining: { CT: -0 } },
      flag: { kind: 'unapplied', sessionUnitId: 'u-a', matchIds: [MATCH] },
    } as unknown as ILegacyCombatStateQuarantineRecord,
  ]);
  service.close();
  resetIndexedDBService();
  resetCustomUnitService();

  const matchLog = new MatchLogStorage({
    indexedDB: factory,
    scheduleFrame: (run) => run(),
    now: () => '2026-12-14T00:00:00.000Z',
  });
  await matchLog.upsertMatchMetadata({
    matchId: MATCH,
    hostPeerId: 'host',
    guestPeerId: null,
    status: 'active',
    assignedCatalogUnits: [
      {
        sessionUnitId: 'u-a',
        unit: {
          unitId: 'roster-unit-1',
          unitRef: DESIGN,
          unitSource: 'custom',
          sourceVersion: 1,
        },
        digest: 'd',
      },
    ],
  });
  await Promise.all(
    gameEvents().map((event) => matchLog.appendEvent(MATCH, event)),
  );
  matchLog.close();
}

async function capture(
  local: Storage,
  factory: IDBFactory,
): Promise<IBrowserStoreSnapshot> {
  const result = await captureBrowserStores(
    { localStorage: local, indexedDB: factory },
    { now: () => '2026-12-14T12:00:00.000Z' },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.refusals));
  return result.snapshot;
}

function inventoryOf(snapshot: IBrowserStoreSnapshot): IBrowserInventory {
  const result = buildBrowserInventory(snapshot);
  if (!result.ok) throw new Error(JSON.stringify(result.refusals));
  return result.inventory;
}

function find(
  inventory: IBrowserInventory,
  kind: Kind,
  id?: string | null,
): IBrowserInventoryItem {
  const item = inventory.items.find(
    (i) => i.kind === kind && (id === undefined || i.id === id),
  );
  if (!item) throw new Error(`no ${kind} ${String(id)}`);
  return item;
}

const codes = (item: IBrowserInventoryItem) => item.issues.map((i) => i.code);

/** Every captured record is the `$` source of exactly one item. */
function expectEveryRecordListedOnce(
  snapshot: IBrowserStoreSnapshot,
  inventory: IBrowserInventory,
): void {
  const expected = [
    ...snapshot.localStorage.entries.map((e) => `localStorage|${e.key}`),
    ...snapshot.databases.flatMap((db) =>
      db.stores.flatMap((s) =>
        s.records
          .filter((r) => !r.key.includes('saving:'))
          .map((r) => `${db.name}/${s.name}|${r.key}`),
      ),
    ),
  ].sort();
  const roots = inventory.items
    .filter((i) => i.source.path === '$')
    .map((i) => `${i.source.location}|${i.source.key}`)
    .sort();
  expect(roots).toEqual(expected);
}

describe('semantic browser inventory', () => {
  it('lists every record with source ids, versions, campaign links and the design hash', async () => {
    const factory = new IDBFactory();
    await populate(factory);
    const snapshot = await capture(memoryStorage(healthyLocal()), factory);
    const before = JSON.stringify(snapshot);

    const inventory = inventoryOf(snapshot);

    expect(JSON.stringify(snapshot)).toBe(before);
    expectEveryRecordListedOnce(snapshot, inventory);
    expect(inventory.snapshotProof).toBe(snapshot.proof);
    expect(inventory.databases).toEqual([
      { name: MEK, present: true, version: 5 },
      { name: MATCH_LOG_DB_NAME, present: true, version: 3 },
    ]);

    const unit = find(inventory, Kind.CustomUnitDesign, DESIGN);
    expect(unit).toMatchObject({
      status: Status.Verified,
      joinKey: { family: Family.CustomUnit, id: DESIGN },
      versions: { database: 5, envelope: null, schema: null },
      source: { location: `${MEK}/${STORES.CUSTOM_UNITS}`, path: '$' },
    });
    // A server row stores JSON.stringify(unit) and may carry another id.
    const serverData = JSON.stringify({ ...design, id: 'editor-tab-3' });
    expect(unit.designContentHash).toBe(
      computeDesignContentHash(JSON.parse(serverData)),
    );
    expect(unit.designContentHash).toMatch(/^[0-9a-f]{64}$/);

    const active = find(inventory, Kind.ActiveCampaignCopy, CAMPAIGN);
    const record = find(inventory, Kind.CampaignRecord, CAMPAIGN);
    for (const campaign of [active, record]) {
      expect(campaign).toMatchObject({
        status: Status.Verified,
        campaignId: CAMPAIGN,
        joinKey: { family: Family.Campaign, id: CAMPAIGN },
        localOnly: false,
      });
    }
    expect(find(inventory, Kind.PendingWrite, CAMPAIGN).status).toBe(
      Status.Verified,
    );
    const pending = inventory.items.filter(
      (i) => i.kind === Kind.PendingOutcome,
    );
    expect(pending).toHaveLength(2);
    for (const outcome of pending) {
      expect(outcome).toMatchObject({
        id: MATCH,
        campaignId: CAMPAIGN,
        status: Status.Verified,
        links: [{ kind: LinkKind.Match, id: MATCH, state: 'resolved' }],
      });
    }
    expect(find(inventory, Kind.ProcessedOutcome, 'match-old').links).toEqual([
      { kind: LinkKind.Match, id: 'match-old', state: 'external' },
    ]);

    const roster = find(inventory, Kind.Roster);
    expect(roster).toMatchObject({
      status: Status.Verified,
      campaignId: CAMPAIGN,
      versions: { envelope: CAMPAIGN_ROSTER_STORE_VERSION },
    });
    expect(find(inventory, Kind.RosterPilot, 'pilot-kay').joinKey).toEqual({
      family: Family.Pilot,
      id: 'pilot-kay',
    });
    expect(find(inventory, Kind.RosterUnit, 'roster-unit-1').links).toEqual([
      {
        kind: LinkKind.CustomDesign,
        id: DESIGN,
        version: 1,
        state: 'resolved',
      },
      { kind: LinkKind.RosterPilot, id: 'pilot-kay', state: 'resolved' },
    ]);
    expect(find(inventory, Kind.RosterUnit, 'roster-unit-2').links).toEqual([
      { kind: LinkKind.CanonicalUnit, id: 'atlas-as7-d', state: 'external' },
    ]);
    expect(find(inventory, Kind.Awards)).toMatchObject({
      status: Status.Verified,
      localOnly: true,
      versions: { envelope: AWARD_STORE_PERSIST_VERSION },
    });
    expect(find(inventory, Kind.UnitDraft)).toMatchObject({
      id: 'draft-tab',
      localOnly: true,
      status: Status.Verified,
    });
    expect(find(inventory, Kind.CampaignMissions).campaignId).toBe(CAMPAIGN);
    expect(find(inventory, Kind.Unrecognized)).toMatchObject({
      status: Status.Unsupported,
      source: { key: 'mekstation-appearance' },
    });

    expect(find(inventory, Kind.UnitMetadata, DESIGN)).toMatchObject({
      status: Status.Unsupported,
      links: [{ kind: LinkKind.CustomDesign, id: DESIGN, state: 'resolved' }],
    });
    expect(find(inventory, Kind.Formula, 'eq-var').status).toBe(
      Status.Verified,
    );
    expect(find(inventory, Kind.VaultPilot, 'pilot-kay')).toMatchObject({
      status: Status.Unsupported,
      joinKey: { family: Family.Pilot, id: 'pilot-kay' },
    });
    expect(codes(find(inventory, Kind.CampaignUnitInstance, 'inst-1'))).toEqual(
      [Issue.NoLiveOwner],
    );
    expect(find(inventory, Kind.QuarantineRecord, 'u-a')).toMatchObject({
      status: Status.Verified,
      campaignId: CAMPAIGN,
      links: [{ kind: LinkKind.Match, id: MATCH, state: 'resolved' }],
    });

    const match = find(inventory, Kind.Match, MATCH);
    expect(match).toMatchObject({
      status: Status.Verified,
      joinKey: { family: Family.Match, id: MATCH },
      links: [
        {
          kind: LinkKind.CustomDesign,
          id: DESIGN,
          version: 1,
          state: 'resolved',
        },
      ],
    });
    const events = inventory.items.filter((i) => i.kind === Kind.MatchEvent);
    expect(events).toHaveLength(6);
    expect(events.every((e) => e.status === Status.Verified)).toBe(true);

    const campaign = inventory.campaigns.find((c) => c.campaignId === CAMPAIGN);
    const linkedKinds = new Set(
      campaign?.items.map((index) => inventory.items[index].kind),
    );
    expect([...linkedKinds].sort()).toEqual(
      [
        Kind.ActiveCampaignCopy,
        Kind.CampaignForces,
        Kind.CampaignMissions,
        Kind.CampaignRecord,
        Kind.CampaignUnitInstance,
        Kind.PendingOutcome,
        Kind.PendingWrite,
        Kind.ProcessedOutcome,
        Kind.QuarantineRecord,
        Kind.QuarantineSet,
        Kind.Roster,
        Kind.RosterPilot,
        Kind.RosterUnit,
      ].sort(),
    );
    expect(inventory.complete).toBe(false);
    expect(inventory.counts.reduce((sum, count) => sum + count.count, 0)).toBe(
      inventory.items.length,
    );
  });

  it('leaves out the marks that saves keep among the events', async () => {
    const factory = new IDBFactory();
    await populate(factory);
    const snapshot = await capture(memoryStorage(healthyLocal()), factory);
    const rows = snapshot.databases
      .flatMap(({ stores }) => stores)
      .find(({ name }) => name === MATCH_LOG_STORES.MATCH_EVENTS)!.records;
    const events = inventoryOf(snapshot).items.filter(
      ({ kind }) => kind === Kind.MatchEvent,
    );
    expect(rows).toHaveLength(events.length + 1);
  });

  it('hands back the exact captured bytes for any item, and nothing for a stale proof', async () => {
    const factory = new IDBFactory();
    await populate(factory);
    const local = healthyLocal();
    const snapshot = await capture(memoryStorage(local), factory);
    const inventory = inventoryOf(snapshot);

    const roster = find(inventory, Kind.Roster);
    expect(readBrowserInventorySource(snapshot, roster.source)).toBe(
      local['campaign-roster-store'],
    );
    const unit = find(inventory, Kind.CustomUnitDesign, DESIGN);
    const store = snapshot.databases[0].stores.find(
      (s) => s.name === STORES.CUSTOM_UNITS,
    );
    expect(readBrowserInventorySource(snapshot, unit.source)).toBe(
      store?.records[0].value,
    );
    expect(
      readBrowserInventorySource(snapshot, { ...unit.source, proof: 'x' }),
    ).toBeNull();
  });

  it('lists invalid nested envelopes, dangling references and ambiguity instead of dropping them', async () => {
    const factory = new IDBFactory();
    await populate(factory);
    await rawPut(
      factory,
      MEK,
      STORES.CUSTOM_UNITS,
      { id: 'custom-other', chassis: 'X', variant: 'Y' },
      'custom-mixed',
    );
    await rawPut(
      factory,
      MEK,
      STORES.LEGACY_COMBAT_STATE_QUARANTINE,
      [
        {
          source: 'unapplied-delta',
          campaignId: 'camp-other',
          sessionUnitId: 'u-z',
          delta: {},
        },
      ],
      'camp-beta',
    );
    await rawPut(factory, MATCH_LOG_DB_NAME, MATCH_LOG_STORES.MATCH_EVENTS, {
      matchId: MATCH,
      sequence: 9,
      event: { id: 'evt-late' },
      savedAt: '2026-12-14T00:00:00.000Z',
    });
    await rawPut(
      factory,
      MATCH_LOG_DB_NAME,
      MATCH_LOG_STORES.OUTCOME_PUBLICATIONS,
      {
        state: 'pending',
        matchId: MATCH,
        terminalEventId: 'evt-terminal',
        terminalSequence: 99,
        createdAt: '2026-12-14T00:00:00.000Z',
      },
    );
    await rawPut(
      factory,
      MATCH_LOG_DB_NAME,
      MATCH_LOG_STORES.OUTCOME_PUBLICATIONS,
      {
        state: 'sent',
        matchId: 'match-x',
        terminalEventId: 'evt-x',
      },
    );
    const local = {
      ...healthyLocal(),
      'campaign-store': envelope({
        campaign: campaignBody({ processedBattleIds: [MATCH] }),
        pendingWrite: { campaignId: CAMPAIGN, baseVersion: -1, editSeq: 0 },
      }),
      'campaign-camp-gamma': envelope(campaignBody({ id: 'camp-delta' })),
      'campaign-roster-store': envelope(
        rosterState({
          units: [
            { unitId: 'ru-1', unitRef: 'x', unitSource: 'bogus' },
            { unitId: 'ru-2', unitRef: 'atlas-as7-d', pilotId: 'pilot-gone' },
          ],
        }),
        2,
      ),
      'mekstation-awards': envelope({ pilotAwards: { p1: ['a'] } }, 1),
      'campaign-store-broken': '{not json',
    };
    const snapshot = await capture(memoryStorage(local), factory);
    const inventory = inventoryOf(snapshot);

    expectEveryRecordListedOnce(snapshot, inventory);
    expect(inventory.complete).toBe(false);
    expect(codes(find(inventory, Kind.PendingWrite))).toEqual([
      Issue.InvalidNestedEnvelope,
    ]);
    const active = find(inventory, Kind.ActiveCampaignCopy, CAMPAIGN);
    expect(active.status).toBe(Status.Ambiguous);
    expect(codes(active)).toEqual([Issue.DivergentCampaignCopies]);
    const conflicted = inventory.items.find(
      (i) =>
        i.kind === Kind.PendingOutcome && i.source.key === 'campaign-store',
    );
    expect(conflicted && codes(conflicted)).toEqual([
      Issue.OutcomeBothPendingAndProcessed,
    ]);
    expect(codes(find(inventory, Kind.CampaignRecord, 'camp-delta'))).toEqual([
      Issue.IdKeyMismatch,
    ]);
    expect(find(inventory, Kind.CampaignRecord, 'camp-delta').status).toBe(
      Status.Invalid,
    );
    expect(codes(find(inventory, Kind.Roster))).toEqual([
      Issue.RequiresMigration,
    ]);
    expect(codes(find(inventory, Kind.RosterUnit, 'ru-1'))).toEqual([
      Issue.InvalidNestedEnvelope,
    ]);
    expect(find(inventory, Kind.RosterUnit, 'ru-2')).toMatchObject({
      status: Status.Unresolved,
      links: [
        { kind: LinkKind.CanonicalUnit, id: 'atlas-as7-d', state: 'external' },
        { kind: LinkKind.RosterPilot, id: 'pilot-gone', state: 'dangling' },
      ],
    });
    expect(find(inventory, Kind.Awards).status).toBe(Status.Ambiguous);
    expect(codes(find(inventory, Kind.Awards))).toEqual([
      Issue.ContentDroppedByMigration,
    ]);
    expect(
      codes(find(inventory, Kind.CustomUnitDesign, 'custom-mixed')),
    ).toEqual([Issue.IdKeyMismatch]);
    const strayQuarantine = inventory.items.find(
      (i) => i.kind === Kind.QuarantineRecord && i.campaignId === 'camp-beta',
    );
    expect(strayQuarantine && codes(strayQuarantine)).toEqual([
      Issue.IdKeyMismatch,
      Issue.MissingField,
    ]);
    // Sequences 0..5 are kept, so 6..8 are provably lost before 9.
    expect(find(inventory, Kind.MatchEvent, 'evt-late').issues).toEqual([
      {
        code: Issue.DanglingReference,
        detail: 'previous sequence absent (3 missing)',
      },
    ]);
    const publications = inventory.items.filter(
      (i) => i.kind === Kind.OutcomePublication,
    );
    expect(publications.map((p) => [p.status, codes(p)])).toEqual(
      expect.arrayContaining([
        [Status.Invalid, [Issue.InvalidNestedEnvelope]],
        [Status.Unresolved, [Issue.DanglingReference]],
      ]),
    );
    expect(
      find(inventory, Kind.OutcomePublication, MATCH).links,
    ).toContainEqual({
      kind: LinkKind.MatchEvent,
      id: 'evt-terminal',
      state: 'dangling',
    });
    expect(
      inventory.items.find((i) => i.source.key === 'campaign-store-broken'),
    ).toMatchObject({
      kind: Kind.CampaignRecord,
      status: Status.Invalid,
      issues: [{ code: Issue.Unreadable }],
    });
  });

  it('reads slot-protected campaigns through the lifecycle owner and keeps both copies listed', async () => {
    const local = memoryStorage();
    const owner = createLifecycleAwareStorage(local, () => 42);
    const inert = campaignBody({
      missions: [
        [
          'm1',
          { id: 'm1', lifecycleRulesVersion: LIFECYCLE_RULES_READER_MAX + 1 },
        ],
      ],
    });
    owner.setItem(`campaign-${CAMPAIGN}`, envelope(inert));
    expect(local.getItem(`campaign-${CAMPAIGN}.lifecycle`)).not.toBeNull();
    local.setItem(
      'campaign-camp-orphan.lifecycle',
      JSON.stringify({ stamp: 1, campaignId: 'camp-orphan', value: '{}' }),
    );
    const noticesBefore = getOutdatedTabNotices();

    const snapshot = await capture(local, new IDBFactory());
    const inventory = inventoryOf(snapshot);

    expectEveryRecordListedOnce(snapshot, inventory);
    const record = find(inventory, Kind.CampaignRecord, CAMPAIGN);
    expect(record.source.key).toBe(`campaign-${CAMPAIGN}`);
    expect(codes(record)).toEqual([Issue.LifecycleSlotSupersedes]);
    expect(record.links).toContainEqual({
      kind: LinkKind.StorageKey,
      id: `campaign-${CAMPAIGN}.lifecycle`,
      state: 'resolved',
    });
    const outcome = find(inventory, Kind.PendingOutcome, MATCH);
    expect(outcome.source).toMatchObject({
      key: `campaign-${CAMPAIGN}.lifecycle`,
      path: '$.value=>$.state.pendingBattleOutcomes[0]',
    });
    const slots = inventory.items.filter((i) => i.kind === Kind.LifecycleSlot);
    expect(
      slots.map((s) => [s.id, s.status, codes(s), s.campaignId]).sort(),
    ).toEqual([
      [`campaign-${CAMPAIGN}`, Status.Verified, [], CAMPAIGN],
      [
        'campaign-camp-orphan',
        Status.Unresolved,
        [Issue.DanglingReference],
        'camp-orphan',
      ],
    ]);
    expect(getOutdatedTabNotices()).toEqual(noticesBefore);
  });

  it('records an outdated-tab overwrite of a slot-protected key without leaving a notice behind', async () => {
    const local = memoryStorage();
    createLifecycleAwareStorage(local, () => 42).setItem(
      `campaign-${CAMPAIGN}`,
      envelope(
        campaignBody({
          missions: [
            ['m1', { lifecycleRulesVersion: LIFECYCLE_RULES_READER_MAX + 1 }],
          ],
        }),
      ),
    );
    local.setItem(`campaign-${CAMPAIGN}`, envelope(campaignBody()));
    const noticesBefore = getOutdatedTabNotices();

    const inventory = inventoryOf(await capture(local, new IDBFactory()));

    const record = find(inventory, Kind.CampaignRecord, CAMPAIGN);
    expect(record.status).toBe(Status.Ambiguous);
    expect(codes(record)).toEqual([
      Issue.OutdatedTabWrite,
      Issue.LifecycleSlotSupersedes,
    ]);
    expect(getOutdatedTabNotices()).toEqual(noticesBefore);
  });

  it('refuses a snapshot whose proofs or format do not verify', async () => {
    const snapshot = await capture(
      memoryStorage(healthyLocal()),
      new IDBFactory(),
    );
    const tampered: IBrowserStoreSnapshot = {
      ...snapshot,
      localStorage: {
        ...snapshot.localStorage,
        entries: snapshot.localStorage.entries.map((e) =>
          e.key === 'campaign-roster-store' ? { ...e, value: '{}' } : e,
        ),
      },
    };
    const refused = buildBrowserInventory(tampered);
    expect(refused.ok).toBe(false);
    if (!refused.ok) {
      expect(refused.refusals[0]).toMatchObject({
        code: BrowserRefusalCode.ProofMismatch,
        location: 'localStorage:campaign-roster-store',
      });
    }
    const wrongFormat = buildBrowserInventory({
      ...snapshot,
      formatVersion: 2,
    } as unknown as IBrowserStoreSnapshot);
    expect(wrongFormat).toMatchObject({
      ok: false,
      refusals: [{ code: BrowserRefusalCode.InvalidSnapshot }],
    });
  });

  it('keeps record bodies out of the inventory', async () => {
    const factory = new IDBFactory();
    await populate(factory);
    const inventory = inventoryOf(
      await capture(memoryStorage(healthyLocal()), factory),
    );
    expect(JSON.stringify(inventory)).not.toContain(SECRET);
  });
});

describe('computeDesignContentHash', () => {
  it('ignores the top-level id and key order but not content, and hashes Dates as JSON', () => {
    const a = { id: 'one', chassis: 'Locust', armor: { CT: 9, LT: 4 } };
    const b = { armor: { LT: 4, CT: 9 }, chassis: 'Locust', id: 'two' };
    expect(computeDesignContentHash(a)).toBe(computeDesignContentHash(b));
    expect(computeDesignContentHash(a)).not.toBe(
      computeDesignContentHash({ ...a, armor: { CT: 8, LT: 4 } }),
    );
    expect(
      computeDesignContentHash({ ...a, armor: { ...a.armor, id: 'nested' } }),
    ).not.toBe(computeDesignContentHash(a));
    const when = new Date(Date.UTC(2026, 0, 2));
    expect(computeDesignContentHash({ savedAt: when })).toBe(
      computeDesignContentHash({ savedAt: when.toISOString() }),
    );
    expect(computeDesignContentHash([a])).toBeNull();
    expect(computeDesignContentHash(null)).toBeNull();
  });
});
