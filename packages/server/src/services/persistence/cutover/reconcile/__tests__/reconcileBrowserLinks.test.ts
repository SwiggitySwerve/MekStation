import Database from 'better-sqlite3';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { createHash } from 'node:crypto';
import { promises as fs, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { deserialize, serialize } from 'node:v8';

import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { IGameEvent } from '@/types/gameplay/GameSessionInterfaces';

import { MatchLogStorage } from '@/lib/p2p/matchLogStorage';
import {
  captureBrowserStores,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';
/**
 * Phase 5 offline join of a browser snapshot with the SQLite link
 * inventory and the file history report, proven on generated copies only:
 * fake-indexeddb factories and in-memory Storage written by the live
 * owners, SQLite stores built by the link inventory's own fixture, and
 * replay files analysed by the file adapter in a fresh temp directory.
 *
 * @spec packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 * @spec openspec/specs/campaign-persistence/spec.md
 */
import { memoryStorage } from '@/services/persistence/cutover/browser/__tests__/memoryStorage';
import {
  getIndexedDBService,
  resetIndexedDBService,
  STORES,
} from '@/services/persistence/IndexedDBService';
import {
  getCustomUnitService,
  resetCustomUnitService,
} from '@/services/units/CustomUnitService';
import { CAMPAIGN_ROSTER_STORE_VERSION } from '@/stores/campaign/useCampaignRosterStore';
import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import {
  createGameSession,
  endGame,
  startGame,
} from '@/utils/gameplay/gameSessionCore';

import {
  CampaignJoinStatus,
  DesignJoinStatus,
  type IBrowserLinkReconciliation,
  LinkResolution,
  MatchJoinStatus,
  ReconcileBlockerCode as Code,
  reconcileBrowserLinks,
} from '..';
import {
  analyzeFileHistory,
  FileRecordKind,
  type IFileHistoryReport,
  inventoryFiles,
} from '../../files';
import { inventorySqliteLinks, type ISqliteLinkInventory } from '../../links';
import {
  buildLinkStores,
  CAMPAIGN,
  DESIGN,
  HOSTED_MATCH,
  type ILinkStorePaths,
  openCopies,
} from '../../links/__tests__/linkStores';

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

const SECRET = 'SECRET-sentinel-qq';
const AT = '2026-12-14T00:00:00.000Z';
const BROWSER_DESIGN = 'custom-browser-only';
const BROWSER_CAMPAIGN = 'camp-browser';
const BROWSER_MATCH = 'match-browser';
const SHARED_DESIGN = {
  chassis: 'Alpha',
  variant: `A ${SECRET}`,
  tonnage: 20,
  armor: 3,
};
const sqlText = (value: unknown) =>
  `'${JSON.stringify(value).replace(/'/g, "''")}'`;
/** Version 3 of the shared design holds exactly the browser's content. */
const BASE_SQL = `
  INSERT INTO unit_versions (id, unit_id, version, data, saved_at)
    VALUES ('${DESIGN}-v3', '${DESIGN}', 3, ${sqlText(SHARED_DESIGN)}, '${AT}');
  UPDATE custom_units SET current_version = 3 WHERE id = '${DESIGN}';
`;

let root: string;
let paths: ILinkStorePaths;
let sqliteBody: Record<string, unknown>;
let caseIndex = 0;

beforeAll(async () => {
  root = mkdtempSync(path.join(tmpdir(), 'browser-links-'));
  paths = await buildLinkStores(root);
  const db = new Database(paths.campaignPath, {
    readonly: true,
    fileMustExist: true,
  });
  const row = db
    .prepare('SELECT payload FROM campaigns WHERE id = ?')
    .get(CAMPAIGN) as { payload: string };
  db.close();
  sqliteBody = (JSON.parse(row.payload) as { body: Record<string, unknown> })
    .body;
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

function caseDir(): string {
  return mkdtempSync(path.join(root, `case-${(caseIndex += 1)}-`));
}

// ---------------------------------------------------------------- browser

const envelope = (state: unknown, version?: number): string =>
  JSON.stringify(version === undefined ? { state } : { state, version });

const eventCache = new Map<string, IGameEvent[]>();

/** One history per match id, so every store sees the very same events. */
function matchEvents(matchId: string, finished = true): IGameEvent[] {
  const cacheKey = `${matchId}:${finished}`;
  const cached = eventCache.get(cacheKey);
  if (cached) return cached;
  const started = startGame(
    createGameSession(
      {
        mapRadius: 7,
        turnLimit: 10,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [],
      { id: matchId, createdAt: AT },
    ),
    GameSide.Player,
  );
  const events = [
    ...(finished ? endGame(started, GameSide.Opponent, 'destruction') : started)
      .events,
  ];
  eventCache.set(cacheKey, events);
  return events;
}

interface IBrowserCase {
  readonly local?: Record<string, string | null>;
  readonly sharedBody?: Record<string, unknown>;
  readonly roster?: Record<string, unknown>;
  readonly logs?: Record<string, readonly IGameEvent[]>;
  readonly assigned?: readonly IAssignedCatalogUnit[];
  readonly vaultPilot?: string;
}

function baseLocal(input: IBrowserCase): Record<string, string> {
  const roster = input.roster ?? sqliteBody.rosterProjection;
  const local: Record<string, string | null> = {
    [`campaign-${CAMPAIGN}`]: envelope(input.sharedBody ?? sqliteBody),
    'campaign-roster-store': envelope(roster, CAMPAIGN_ROSTER_STORE_VERSION),
    [`campaign-${BROWSER_CAMPAIGN}`]: envelope({
      id: BROWSER_CAMPAIGN,
      name: `Browser ${SECRET}`,
      pendingBattleOutcomes: [{ matchId: BROWSER_MATCH, contractId: null }],
      processedBattleIds: [],
      coopSession: { grantToken: SECRET },
    }),
    [`forces-${BROWSER_CAMPAIGN}`]: envelope({ forces: [] }, 0),
    'megamek-unit-draft-tab': envelope({ isModified: true }, 0),
    ...input.local,
  };
  return Object.fromEntries(
    Object.entries(local).filter(
      (entry): entry is [string, string] => entry[1] !== null,
    ),
  );
}

async function snapshotOf(
  input: IBrowserCase = {},
): Promise<IBrowserStoreSnapshot> {
  const factory = new IDBFactory();
  Object.defineProperty(globalThis, 'indexedDB', {
    value: factory,
    configurable: true,
    writable: true,
  });
  resetIndexedDBService();
  resetCustomUnitService();
  const units = getCustomUnitService();
  const create = units.create as (unit: unknown, id: string) => Promise<string>;
  await create(SHARED_DESIGN, DESIGN);
  await create(
    { chassis: 'Scout', variant: 'S-1', tonnage: 15, armor: 1 },
    BROWSER_DESIGN,
  );
  if (input.vaultPilot) {
    await getIndexedDBService().put(STORES.PILOTS, input.vaultPilot, {
      id: input.vaultPilot,
    });
  }
  getIndexedDBService().close();
  resetIndexedDBService();
  resetCustomUnitService();

  const matchLog = new MatchLogStorage({
    indexedDB: factory,
    scheduleFrame: (run) => run(),
    now: () => AT,
  });
  const logs = input.logs ?? { [BROWSER_MATCH]: matchEvents(BROWSER_MATCH) };
  for (const [matchId, events] of Object.entries(logs)) {
    await matchLog.upsertMatchMetadata({
      matchId,
      hostPeerId: 'host',
      guestPeerId: null,
      status: 'completed',
      ...(input.assigned && matchId === BROWSER_MATCH
        ? { assignedCatalogUnits: input.assigned }
        : {}),
    });
    for (const event of events) await matchLog.appendEvent(matchId, event);
  }
  matchLog.close();

  const result = await captureBrowserStores(
    { localStorage: memoryStorage(baseLocal(input)), indexedDB: factory },
    { now: () => '2026-12-14T12:00:00.000Z' },
  );
  if (!result.ok) throw new Error(JSON.stringify(result.refusals));
  return result.snapshot;
}

// ----------------------------------------------------------------- files

async function filesReport(
  tree: Record<string, string>,
): Promise<IFileHistoryReport> {
  const dir = caseDir();
  for (const [relative, contents] of Object.entries(tree)) {
    const target = path.join(dir, ...relative.split('/'));
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, contents);
  }
  const inventoried = await inventoryFiles(
    dir,
    Object.keys(tree).map((p) => ({
      path: p,
      kind: p.endsWith('.jsonl')
        ? FileRecordKind.ReplayLog
        : FileRecordKind.SimulationSnapshot,
    })),
  );
  if (!inventoried.ok) throw new Error(JSON.stringify(inventoried.failures));
  return analyzeFileHistory(dir, inventoried.inventory);
}

const ndjson = (events: readonly IGameEvent[]) =>
  events.map((event) => JSON.stringify(event)).join('\n');

// ---------------------------------------------------------------- sqlite

interface ISqliteCase {
  readonly campaign: Database.Database;
  readonly inventory: ISqliteLinkInventory;
  readonly campaignFile: string;
  readonly close: () => void;
}

function sqliteCase(extraSql = ''): ISqliteCase {
  const dir = caseDir();
  const copies = openCopies(paths, dir, { campaign: BASE_SQL + extraSql });
  return {
    campaign: copies.campaign,
    inventory: inventorySqliteLinks({
      campaign: copies.campaign,
      matches: copies.matches,
    }),
    campaignFile: path.join(dir, 'campaign-copy.db'),
    close: copies.close,
  };
}

async function reconcile(
  browser: IBrowserCase = {},
  options: { sql?: string; files?: IFileHistoryReport | null } = {},
): Promise<IBrowserLinkReconciliation> {
  const snapshot = await snapshotOf(browser);
  const files =
    options.files === null
      ? undefined
      : (options.files ??
        (await filesReport({
          [`matches/${BROWSER_MATCH}.jsonl`]: ndjson(
            matchEvents(BROWSER_MATCH),
          ),
        })));
  const store = sqliteCase(options.sql);
  try {
    return reconcileBrowserLinks({
      snapshot,
      sqlite: store.inventory,
      campaign: store.campaign,
      files,
    });
  } finally {
    store.close();
  }
}

const blockerCodes = (report: IBrowserLinkReconciliation) =>
  report.blockers.map((blocker) => `${blocker.code} ${blocker.id ?? '-'}`);

const sha256 = (bytes: Buffer) =>
  createHash('sha256').update(bytes).digest('hex');

// ----------------------------------------------------------------- tests

describe('reconcileBrowserLinks on consistent stores', () => {
  it('joins designs, campaigns, roster, pilots, outcomes and match logs cleanly', async () => {
    const snapshot = await snapshotOf();
    const files = await filesReport({
      [`matches/${BROWSER_MATCH}.jsonl`]: ndjson(matchEvents(BROWSER_MATCH)),
    });
    const store = sqliteCase();
    const before = sha256(readFileSync(store.campaignFile));
    const changesBefore = store.campaign
      .prepare('SELECT total_changes() AS n')
      .get();
    let report: IBrowserLinkReconciliation;
    let again: IBrowserLinkReconciliation;
    try {
      report = reconcileBrowserLinks({
        snapshot,
        sqlite: store.inventory,
        campaign: store.campaign,
        files,
      });
      again = reconcileBrowserLinks({
        snapshot,
        sqlite: store.inventory,
        campaign: store.campaign,
        files,
      });
      expect(
        store.campaign.prepare('SELECT total_changes() AS n').get(),
      ).toEqual(changesBefore);
    } finally {
      store.close();
    }
    expect(sha256(readFileSync(store.campaignFile))).toBe(before);
    expect(again).toEqual(report);

    expect(report.blockers).toEqual([]);
    expect(report.clean).toBe(true);
    expect(report.snapshotProof).toBe(snapshot.proof);
    expect(report.sqliteInventoryHash).toBe(store.inventory.inventoryHash);

    expect(
      report.designs.map((d) => [d.designId, d.status, d.matchedVersions]),
    ).toEqual([
      [DESIGN, DesignJoinStatus.Same, [3]],
      [BROWSER_DESIGN, DesignJoinStatus.BrowserOnly, []],
    ]);
    expect(report.campaigns.map((c) => [c.campaignId, c.status])).toEqual([
      [CAMPAIGN, CampaignJoinStatus.Same],
      [BROWSER_CAMPAIGN, CampaignJoinStatus.BrowserOnly],
    ]);
    const fileStream =
      files.records[0].kind === FileRecordKind.ReplayLog
        ? files.records[0].stream
        : null;
    expect(fileStream).not.toBeNull();
    expect(report.matches).toEqual([
      expect.objectContaining({
        matchId: BROWSER_MATCH,
        status: MatchJoinStatus.Same,
        fileStreams: [`matches/${BROWSER_MATCH}.jsonl`],
        sqliteHistory: false,
        stateDigest: fileStream?.stateDigest,
        openingDigest: fileStream?.openingDigest,
        eventsSha256: fileStream?.eventsSha256,
        state: 'finished',
      }),
    ]);

    const resolved = (kind: string, id: string) =>
      report.links
        .filter((l) => l.kind === kind && l.targetId === id)
        .map((l) => l.resolvedIn);
    // Roster pins resolve to SQLite saved versions; outcomes to each store.
    expect(resolved('custom-design', DESIGN)).toEqual([
      [LinkResolution.Browser, LinkResolution.Sqlite],
      [LinkResolution.Browser, LinkResolution.Sqlite],
    ]);
    expect(resolved('match', HOSTED_MATCH)).toEqual([[LinkResolution.Sqlite]]);
    expect(resolved('match', BROWSER_MATCH)).toContainEqual([
      LinkResolution.Browser,
      LinkResolution.Files,
    ]);
    expect(resolved('roster-pilot-to-vault-pilot', 'pilot-ace')).toEqual([
      [LinkResolution.Sqlite],
    ]);
    expect(resolved('roster-pilot-to-vault-pilot', 'npc-2')).toEqual([
      [LinkResolution.Absent],
    ]);
    expect(report.counts.links[LinkResolution.Dangling]).toBe(0);

    // Browser-only records are listed for the conversion to carry.
    const preserved = report.preserved.map((r) => `${r.location} ${r.key}`);
    expect(preserved).toEqual(
      expect.arrayContaining([
        `localStorage campaign-${BROWSER_CAMPAIGN}`,
        `localStorage forces-${BROWSER_CAMPAIGN}`,
        'localStorage megamek-unit-draft-tab',
      ]),
    );
    expect(
      report.preserved.some(
        (r) =>
          r.location.endsWith('/customUnits') || r.key.includes(BROWSER_DESIGN),
      ),
    ).toBe(true);
    expect(
      report.preserved.filter(
        (r) => r.location === 'mekstation-match-log/matchEvents',
      ).length,
    ).toBe(matchEvents(BROWSER_MATCH).length);
    expect(
      report.preserved.some((r) => r.key.includes(`campaign-${CAMPAIGN}`)),
    ).toBe(false);
    expect(report.counts.preserved).toBe(report.preserved.length);
    expect(JSON.stringify(report)).not.toContain(SECRET);
  });
});

describe('reconcileBrowserLinks blocks on conflicting evidence', () => {
  it('refuses a different recorded event even when both histories fold to the same result', async () => {
    const events = matchEvents(BROWSER_MATCH);
    const other = events.map((event, index) =>
      index === 1 ? { ...event, id: 'different-event-identity' } : event,
    );
    const report = await reconcile(
      {},
      {
        files: await filesReport({
          [`matches/${BROWSER_MATCH}.jsonl`]: ndjson(other),
        }),
      },
    );
    expect(report.matches[0].status).toBe(MatchJoinStatus.Divergent);
    expect(report.blockers[0].detail).toContain('eventsSha256');
  });

  it('blocks a divergent design and accepts a superseded one', async () => {
    const divergent = await reconcile(
      {},
      {
        sql: `UPDATE unit_versions SET data = ${sqlText({ ...SHARED_DESIGN, armor: 4 })}
                WHERE unit_id = '${DESIGN}' AND version = 3;`,
      },
    );
    expect(blockerCodes(divergent)).toEqual([`design-divergent ${DESIGN}`]);
    expect(divergent.clean).toBe(false);
    expect(divergent.designs.find((d) => d.designId === DESIGN)).toMatchObject({
      status: DesignJoinStatus.Divergent,
      matchedVersions: [],
    });

    const superseded = await reconcile(
      {},
      {
        sql: `INSERT INTO unit_versions (id, unit_id, version, data, saved_at)
                VALUES ('${DESIGN}-v4', '${DESIGN}', 4, ${sqlText({ ...SHARED_DESIGN, armor: 9 })}, '${AT}');
              UPDATE custom_units SET current_version = 4 WHERE id = '${DESIGN}';`,
      },
    );
    expect(blockerCodes(superseded)).toEqual([]);
    expect(superseded.designs.find((d) => d.designId === DESIGN)).toMatchObject(
      {
        status: DesignJoinStatus.Superseded,
        currentVersion: 4,
        matchedVersions: [3],
      },
    );
  });

  it('blocks missing and unverifiable design version pins', async () => {
    const roster = sqliteBody.rosterProjection as {
      units: { sourceVersion: number }[];
    };
    const report = await reconcile({
      roster: {
        ...roster,
        units: roster.units.map((unit, i) =>
          i === 0 ? { ...unit, sourceVersion: 9 } : unit,
        ),
      },
      assigned: [
        {
          sessionUnitId: 'u-a',
          unit: {
            unitId: 'roster-x',
            unitRef: BROWSER_DESIGN,
            unitSource: 'custom',
            sourceVersion: 1,
          },
          digest: 'd',
        } as unknown as IAssignedCatalogUnit,
      ],
    });
    expect(blockerCodes(report)).toEqual([
      `design-version-missing ${DESIGN}`,
      `design-version-unverifiable ${BROWSER_DESIGN}`,
      `roster-divergent ${CAMPAIGN}`,
    ]);
    expect(
      report.blockers.find((b) => b.code === Code.RosterDivergent)?.detail,
    ).toBe('unit unit-a design');
  });

  it('blocks a divergent campaign copy and an outcome pending in SQLite but processed in the browser', async () => {
    const report = await reconcile({
      sharedBody: {
        ...sqliteBody,
        pendingBattleOutcomes: [],
        processedBattleIds: [
          ...(sqliteBody.processedBattleIds as string[]),
          HOSTED_MATCH,
        ],
      },
    });
    expect(blockerCodes(report)).toEqual([
      `campaign-divergent ${CAMPAIGN}`,
      `outcome-conflict ${HOSTED_MATCH}`,
    ]);
    expect(report.blockers[0].detail).toBe(
      '1 of 1 browser copies differ; pending ids only in browser 0, only in SQLite 1; processed ids only in browser 1, only in SQLite 0',
    );
    expect(JSON.stringify(report)).not.toContain(SECRET);
  });

  it('blocks references no store holds and a vault pilot held by both', async () => {
    const report = await reconcile({
      local: {
        [`missions-camp-ghost`]: envelope({ missions: [] }, 0),
        [`campaign-${BROWSER_CAMPAIGN}`]: envelope({
          id: BROWSER_CAMPAIGN,
          pendingBattleOutcomes: [{ matchId: 'match-nowhere' }],
          processedBattleIds: ['match-purged'],
        }),
      },
      vaultPilot: 'pilot-ace',
    });
    expect(blockerCodes(report)).toEqual([
      'browser-item-not-verified pilot-ace',
      'dangling-reference camp-ghost',
      'dangling-reference match-nowhere',
      'pilot-collision pilot-ace',
    ]);
    expect(
      report.links.find((l) => l.targetId === 'match-purged')?.resolvedIn,
    ).toEqual([LinkResolution.Absent]);
  });

  it('compares match logs through the gated reader and blocks every unprovable case', async () => {
    const short = matchEvents(BROWSER_MATCH, false);
    const divergent = await reconcile(
      {},
      {
        files: await filesReport({
          [`matches/${BROWSER_MATCH}.jsonl`]: ndjson(short),
        }),
      },
    );
    expect(blockerCodes(divergent)).toEqual([
      `match-log-divergent ${BROWSER_MATCH}`,
    ]);
    expect(divergent.blockers[0].detail).toMatch(
      /^browser log differs from the carried history in .*stateDigest/,
    );
    expect(divergent.matches[0]).toMatchObject({
      status: MatchJoinStatus.Divergent,
      state: 'finished',
      openingDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
      eventsSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });

    const ambiguous = await reconcile(
      {},
      {
        files: await filesReport({
          [`a/${BROWSER_MATCH}.jsonl`]: ndjson(matchEvents(BROWSER_MATCH)),
          [`b/${BROWSER_MATCH}.jsonl`]: ndjson(matchEvents(BROWSER_MATCH)),
        }),
      },
    );
    // The file owner itself flags two logs of one match.
    expect(blockerCodes(ambiguous)).toEqual([`files-report-not-clean -`]);

    // A log and a simulation snapshot of one match pass the file owner.
    const opening = matchEvents(BROWSER_MATCH)[0].payload as {
      config?: { seed?: number };
    };
    const seed = opening.config?.seed ?? 7;
    const twoHistories = await reconcile(
      {},
      {
        files: await filesReport({
          [`matches/${BROWSER_MATCH}.jsonl`]: ndjson(
            matchEvents(BROWSER_MATCH),
          ),
          [`snapshots/${seed}_run.json`]: JSON.stringify({
            seed,
            config: { mapRadius: 7 },
            events: matchEvents(BROWSER_MATCH),
            violations: [],
            timestamp: AT,
          }),
        }),
      },
    );
    expect(blockerCodes(twoHistories)).toEqual([
      `match-log-ambiguous ${BROWSER_MATCH}`,
    ]);
    expect(twoHistories.matches[0]).toMatchObject({
      status: MatchJoinStatus.Ambiguous,
      fileStreams: [
        `matches/${BROWSER_MATCH}.jsonl`,
        `snapshots/${seed}_run.json`,
      ],
    });

    const notComparable = await reconcile({
      logs: {
        [BROWSER_MATCH]: matchEvents(BROWSER_MATCH),
        [HOSTED_MATCH]: matchEvents(HOSTED_MATCH),
      },
    });
    expect(blockerCodes(notComparable)).toEqual([
      `match-log-not-comparable ${HOSTED_MATCH}`,
    ]);

    const events = matchEvents(BROWSER_MATCH);
    const foreign = [
      ...events.slice(0, -1),
      { ...events[events.length - 1], gameId: 'match-other' },
    ];
    const refused = await reconcile(
      { logs: { [BROWSER_MATCH]: foreign } },
      { files: null },
    );
    expect(blockerCodes(refused)).toEqual([
      `match-log-refused ${BROWSER_MATCH}`,
    ]);
    expect(refused.blockers[0].detail).toContain('wrong-match:match-id');
    expect(refused.matches[0]).toMatchObject({
      status: MatchJoinStatus.Refused,
      stateDigest: null,
      openingDigest: null,
      eventsSha256: null,
      state: null,
    });

    const browserOnly = await reconcile({}, { files: null });
    expect(browserOnly.clean).toBe(true);
    expect(browserOnly.matches[0].status).toBe(MatchJoinStatus.BrowserOnly);
  });
});

describe('reconcileBrowserLinks input checks', () => {
  it('refuses a tampered snapshot, inventory, handle or file report', async () => {
    const snapshot = await snapshotOf();
    const files = await filesReport({
      [`matches/${BROWSER_MATCH}.jsonl`]: ndjson(matchEvents(BROWSER_MATCH)),
    });
    const store = sqliteCase();
    const other = sqliteCase(
      `UPDATE unit_versions SET saved_at = '2027-01-01' WHERE version = 3;`,
    );
    try {
      const run = (overrides: Record<string, unknown>) =>
        reconcileBrowserLinks({
          snapshot,
          sqlite: store.inventory,
          campaign: store.campaign,
          files,
          ...overrides,
        });

      const tamperedSnapshot = run({
        snapshot: {
          ...snapshot,
          localStorage: { ...snapshot.localStorage, proof: 'x' },
        },
      });
      expect(tamperedSnapshot.blockers.map((b) => b.code)).toContain(
        Code.SnapshotRefused,
      );
      expect(tamperedSnapshot.designs).toEqual([]);

      const tamperedInventory = run({
        sqlite: { ...store.inventory, designs: [] },
      });
      expect(blockerCodes(tamperedInventory)).toEqual([
        'sqlite-inventory-invalid -',
      ]);
      expect(tamperedInventory.clean).toBe(false);

      const wrongHandle = run({ campaign: other.campaign });
      expect(blockerCodes(wrongHandle)).toEqual([
        `campaign-unreadable ${CAMPAIGN}`,
        `design-unreadable ${DESIGN}`,
        'sqlite-handle-mismatch -',
      ]);
      expect(wrongHandle.blockers[2].detail).toBe(
        'campaign handle differs from the inventory in unit_versions',
      );

      const changedFiles = run({ files: { ...files, clean: false } });
      expect(blockerCodes(changedFiles)).toEqual(['files-report-not-clean -']);
      expect(changedFiles.matches[0].status).toBe(MatchJoinStatus.BrowserOnly);
    } finally {
      store.close();
      other.close();
    }
    expect(() =>
      reconcileBrowserLinks({
        snapshot,
        sqlite: store.inventory,
        campaign: store.campaign,
      }),
    ).toThrow('Supply an open campaign handle');
  });
});
