import '@/lib/p2p/__tests__/battleMatchLog.test-helpers';
import Database from 'better-sqlite3';
import { IDBFactory, IDBKeyRange } from 'fake-indexeddb';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deserialize, serialize } from 'node:v8';

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameEngine } from '@/engine/GameEngine';
import { InteractiveSession } from '@/engine/InteractiveSession';
import { persistInteractiveLaunchRecoveryLog } from '@/engine/InteractiveSession.persistence';
import { buildHostGameUnitFromAdapted } from '@/lib/multiplayer/server/matchHostBootstrapSeeds';
import { buildDefaultMatchUnitBootstrap } from '@/lib/multiplayer/server/matchUnitBootstrap';
import {
  flushMatchLogWrites,
  matchLogStorage,
  MatchLogStorage,
} from '@/lib/p2p/matchLogStorage';
import {
  type IMatchMetadataUpsert,
  MATCH_LOG_DB_NAME,
  MATCH_LOG_STORES,
} from '@/lib/p2p/matchLogStorageSchema';
import {
  readVerifiedAssignment,
  writeCampaignUnitConstruction,
} from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import {
  captureBrowserStores,
  type IBrowserStoreSnapshot,
} from '@/services/persistence/cutover/browser';
/**
 * Phase 5 browser resume proof: active local match logs in a trusted
 * snapshot copy are checked through the gated history reader, the cold
 * recovery hydrator, the recorded seed and dice, and unit rehydration from
 * the installed catalog only. Battles are real engine sessions built from
 * the on-disk catalog; the snapshot is written by the live match-log owner
 * into a fake-indexeddb factory and captured by the browser rehearsal.
 *
 * @see packages/server/src/services/persistence/cutover/RULES.md (Phase 5)
 */
import { memoryStorage } from '@/services/persistence/cutover/browser/__tests__/memoryStorage';
import {
  resetSQLiteService,
  SQLiteService,
} from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  GameEventType,
  GameSide,
  type IGameEvent,
} from '@/types/gameplay/GameSessionInterfaces';
import { Facing } from '@/types/gameplay/HexGridInterfaces';
import { historicalBattleEvents } from '@/utils/gameplay/__tests__/historicalBattle';

import { verifyBrowserContinuations } from '..';

/** Every value the proof hashes, recorded on its way to the real encoder. */
const mockHashed: unknown[] = [];
jest.mock('../../sqlite/sqliteCanonical', () => {
  const actual = jest.requireActual<
    typeof import('../../sqlite/sqliteCanonical')
  >('../../sqlite/sqliteCanonical');
  return {
    ...actual,
    canonicalJson: (value: unknown) => {
      mockHashed.push(value);
      return actual.canonicalJson(value);
    },
  };
});

/** The per-check evidence behind the last proof hash. */
const lastEvidence = () =>
  (mockHashed.at(-1) as { checks: Record<string, unknown>[] }).checks;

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

const AT = '2026-12-14T00:00:00.000Z';
const SEED = 424242;
const ACTIVE = 'match-active';
const RECORDED: RecordedHouseRules = {
  baseId: 'mekstation',
  baseVersion: 1,
  sourceRevision: 4,
  values: { rangedPenaltyPerWound: 0, hullDownCover: 'stack' },
};

interface IBattleOptions {
  readonly seed?: number;
  readonly matchId: string;
  readonly campaignId?: string;
  /** Phase advances after the opening (initiative rolls dice). */
  readonly advances?: number;
  readonly finished?: boolean;
  readonly unitRefs?: readonly string[];
  /** Launch-time constructions by bootstrap index (an assigned copy). */
  readonly designs?: readonly (IFullUnit | undefined)[];
}

/** A real local battle on catalog units, as the browser launch records it. */
function startBattle(options: IBattleOptions): InteractiveSession {
  const catalog = getNodeCanonicalUnitService();
  const units = buildDefaultMatchUnitBootstrap('1v1', 4).map((entry, i) => {
    const unitRef = options.unitRefs?.[i] ?? entry.unitRef;
    const side =
      entry.side === GameSide.Opponent ? GameSide.Opponent : GameSide.Player;
    const full = options.designs?.[i] ?? catalog.getByIdSync(unitRef);
    if (!full) throw new Error(`catalog lacks ${unitRef}`);
    const adapted = {
      ...adaptUnitFromData(full, {
        side,
        position: entry.startHex,
        facing: side === GameSide.Player ? Facing.North : Facing.South,
        gunnery: entry.gunnery,
        piloting: entry.piloting,
      }),
      id: entry.unitId,
      side,
    };
    return {
      adapted,
      gameUnit: buildHostGameUnitFromAdapted(
        { ...entry, unitRef },
        side,
        adapted,
        [],
      ),
    };
  });
  const engine = new GameEngine({
    seed: options.seed ?? SEED,
    mapRadius: 4,
    turnLimit: 8,
    houseRules: RECORDED,
  });
  return engine.createInteractiveSession(
    units
      .filter((u) => u.adapted.side === GameSide.Player)
      .map((u) => u.adapted),
    units
      .filter((u) => u.adapted.side === GameSide.Opponent)
      .map((u) => u.adapted),
    units.map((u) => u.gameUnit),
    options.campaignId
      ? {
          campaignId: options.campaignId,
          contractId: null,
          scenarioId: null,
          encounterId: null,
        }
      : undefined,
  );
}

function battle(options: IBattleOptions): IGameEvent[] {
  const live = startBattle(options);
  for (let i = 0; i < (options.advances ?? 2); i += 1) live.advancePhase();
  if (options.finished) live.concede(GameSide.Opponent);
  const events = JSON.parse(
    JSON.stringify(live.getSession().events),
  ) as IGameEvent[];
  return events.map((event) => ({ ...event, gameId: options.matchId }));
}

/** A new action gets a fresh event id and wall clock on either branch. */
function eventFacts({ id: _id, timestamp: _timestamp, ...facts }: IGameEvent) {
  return facts;
}

interface ILogCase {
  readonly events: readonly IGameEvent[];
  /** Null drops the metadata record the owner writes beside the events. */
  readonly meta?: Partial<IMatchMetadataUpsert> | null;
}

/** Deletes match records directly, leaving their events behind. */
async function dropMetadata(
  factory: IDBFactory,
  matchIds: readonly string[],
): Promise<void> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = factory.open(MATCH_LOG_DB_NAME);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(MATCH_LOG_STORES.MATCHES, 'readwrite');
    for (const id of matchIds)
      tx.objectStore(MATCH_LOG_STORES.MATCHES).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

async function snapshotWith(
  logs: Record<string, ILogCase>,
): Promise<IBrowserStoreSnapshot> {
  const factory = new IDBFactory();
  const storage = new MatchLogStorage({
    indexedDB: factory,
    scheduleFrame: (run) => run(),
    now: () => AT,
  });
  for (const [matchId, { events, meta }] of Object.entries(logs)) {
    if (meta !== null) {
      await storage.upsertMatchMetadata({
        matchId,
        hostPeerId: null,
        guestPeerId: null,
        status: 'active',
        ...meta,
      });
    }
    for (const event of events) await storage.appendEvent(matchId, event);
  }
  await storage.flushPendingWrites();
  storage.close();
  const orphans = Object.keys(logs).filter((id) => logs[id].meta === null);
  if (orphans.length > 0) await dropMetadata(factory, orphans);
  const captured = await captureBrowserStores(
    { localStorage: memoryStorage(), indexedDB: factory },
    { now: () => '2026-12-14T12:00:00.000Z' },
  );
  if (!captured.ok) throw new Error(JSON.stringify(captured.refusals));
  return captured.snapshot;
}

const realFetch = global.fetch;
let fetchSpy: jest.Mock;
let indexedDbReads = 0;

/** The network is trapped for every test, fixtures included. */
beforeEach(() => {
  // The live engine writes asynchronously to its own throwaway database.
  // Finish those writes before trapping the verifier's storage reads.
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    writable: true,
    value: new IDBFactory(),
  });
  fetchSpy = jest.fn(async () => {
    throw new Error('verification must not fetch');
  });
  global.fetch = fetchSpy as unknown as typeof fetch;
});

afterEach(async () => {
  await flushMatchLogWrites();
  matchLogStorage.close();
  global.fetch = realFetch;
  expect(fetchSpy).not.toHaveBeenCalled();
  delete (globalThis as { indexedDB?: unknown }).indexedDB;
});

/** Live browser storage is trapped while the verification runs. */
async function verify(
  snapshot: IBrowserStoreSnapshot,
  options?: Parameters<typeof verifyBrowserContinuations>[1],
) {
  await flushMatchLogWrites();
  matchLogStorage.close();
  const fixture = globalThis.indexedDB;
  indexedDbReads = 0;
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    get: () => {
      indexedDbReads += 1;
      return undefined;
    },
  });
  try {
    return await (options === undefined
      ? verifyBrowserContinuations(snapshot)
      : verifyBrowserContinuations(snapshot, options));
  } finally {
    Object.defineProperty(globalThis, 'indexedDB', {
      value: fixture,
      configurable: true,
      writable: true,
    });
    expect(indexedDbReads).toBe(0);
  }
}

const reasons = (
  result: Awaited<ReturnType<typeof verifyBrowserContinuations>>,
) =>
  result.checks.map((check) => [check.matchId, check.verified, check.reason]);

describe('verifyBrowserContinuations', () => {
  it('refuses a write interrupted after the initiative roll and before its phase change', async () => {
    const events = battle({ matchId: ACTIVE, advances: 1 });
    const at = events.findIndex(
      (event) => event.type === GameEventType.InitiativeRolled,
    );
    expect(at).toBeGreaterThan(0);
    expect(events.slice(at + 1).map((event) => event.type)).toContain(
      GameEventType.PhaseChanged,
    );
    const result = await verify(
      await snapshotWith({
        [ACTIVE]: { events: events.slice(0, at + 1) },
      }),
    );
    expect(reasons(result)).toEqual([
      [
        ACTIVE,
        false,
        expect.stringMatching(
          /^unresolved-provenance: dice: .*incomplete local batch/i,
        ),
      ],
    ]);
    expect(result.clean).toBe(false);
  });
  it('refuses an active battle that rolled initiative without saving the draws', async () => {
    const original = battle({ matchId: ACTIVE });
    expect(
      original.some((event) => event.type === GameEventType.InitiativeRolled),
    ).toBe(true);
    const stripped = original.map((event) => {
      const { rolls: _rolls, ...payload } = event.payload as {
        rolls?: unknown;
      };
      return { ...event, payload } as IGameEvent;
    });
    const result = await verify(
      await snapshotWith({ [ACTIVE]: { events: stripped } }),
    );
    expect(reasons(result)).toEqual([
      [ACTIVE, false, expect.stringMatching(/^unresolved-provenance: dice/)],
    ]);
    expect(result.clean).toBe(false);
  });

  it('continues a persisted battle with the same next commands, dice and state as uninterrupted play', async () => {
    function play(session: InteractiveSession, phases: number) {
      for (let index = 0; index < phases; index++) {
        expect(session.isGameOver()).toBe(false);
        session.runAITurn(GameSide.Player);
        session.runAITurn(GameSide.Opponent);
        session.advancePhase();
      }
    }
    // Seed 1 gives a battle that outlasts the 18 phases played here.
    const live = startBattle({ matchId: ACTIVE, seed: 1 });
    const matchId = live.getSession().id;
    await persistInteractiveLaunchRecoveryLog(live.getSession());
    play(live, 12);
    const before = live.getSession();
    expect(before.currentState.turn).toBeGreaterThan(1);
    await flushMatchLogWrites();
    matchLogStorage.close();
    const captured = await captureBrowserStores({
      localStorage: memoryStorage(),
      indexedDB: globalThis.indexedDB,
    });
    if (!captured.ok) throw new Error(JSON.stringify(captured.refusals));
    const adopt = jest.spyOn(InteractiveSession, 'fromLocalSessionWithUnits');
    try {
      expect(reasons(await verify(captured.snapshot))).toEqual([
        [matchId, true, undefined],
      ]);
      expect(adopt).toHaveBeenCalledTimes(1);
      const resumed = await (adopt.mock.results[0]
        .value as Promise<InteractiveSession>);
      expect(resumed.getSession().currentState).toEqual(before.currentState);
      const next = async (session: InteractiveSession) => {
        // Separate profiles so the two writers cannot conflict.
        Object.defineProperty(globalThis, 'indexedDB', {
          configurable: true,
          writable: true,
          value: new IDBFactory(),
        });
        play(session, 6);
        await flushMatchLogWrites();
        matchLogStorage.close();
        const { currentState, events } = session.getSession();
        return {
          currentState: {
            ...currentState,
            turnEvents: currentState.turnEvents.map(eventFacts),
          },
          events: events.slice(before.events.length).map(eventFacts),
        };
      };
      const uninterrupted = await next(live);
      expect(
        uninterrupted.events.some(
          (e) => e.type === GameEventType.InitiativeRolled,
        ),
      ).toBe(true);
      expect(await next(resumed)).toEqual(uninterrupted);
    } finally {
      adopt.mockRestore();
    }
  });

  it('proves an active seeded local log resumes from the copy and installed catalog', async () => {
    const events = battle({ matchId: ACTIVE });
    const snapshot = await snapshotWith({ [ACTIVE]: { events } });
    const result = await verify(snapshot);
    expect(reasons(result)).toEqual([[ACTIVE, true, undefined]]);
    expect(result.clean).toBe(true);
    expect(result.proofHash).toMatch(/^[0-9a-f]{64}$/);
    // Unassigned evidence keeps its pre-assignment shape (and hash).
    expect(lastEvidence()[0]).not.toHaveProperty('assignedConstructions');
    // Same copy, same proof; a different continuation, a different proof.
    expect((await verify(snapshot)).proofHash).toBe(result.proofHash);
    const longer = await verify(
      await snapshotWith({
        [ACTIVE]: { events: battle({ matchId: ACTIVE, advances: 3 }) },
      }),
    );
    expect(longer.clean).toBe(true);
    expect(longer.proofHash).not.toBe(result.proofHash);
  });

  it('accepts a completed record for review without replaying it', async () => {
    const result = await verify(
      await snapshotWith({
        done: {
          events: battle({ matchId: 'done', finished: true }),
          meta: { status: 'completed', hostPeerId: 'peer-host' },
        },
      }),
    );
    expect(reasons(result)).toEqual([['done', true, undefined]]);
    expect(result.clean).toBe(true);
  });

  it('refuses inconsistent terminal status in either direction', async () => {
    const result = await verify(
      await snapshotWith({
        'active-ended': {
          events: battle({ matchId: 'active-ended', finished: true }),
          meta: { status: 'active' },
        },
        'completed-open': {
          events: battle({ matchId: 'completed-open' }),
          meta: { status: 'completed' },
        },
      }),
    );
    expect(result.clean).toBe(false);
    expect(reasons(result)).toEqual([
      [
        'active-ended',
        false,
        expect.stringMatching(/^inconsistent-terminal-status/),
      ],
      [
        'completed-open',
        false,
        expect.stringMatching(/^inconsistent-terminal-status/),
      ],
    ]);
  });

  it('refuses hosted mirrors, missing metadata and abandoned logs', async () => {
    const result = await verify(
      await snapshotWith({
        mirror: {
          events: battle({ matchId: 'mirror' }),
          meta: { hostPeerId: 'peer-host', guestPeerId: 'peer-guest' },
        },
        orphan: { events: battle({ matchId: 'orphan' }), meta: null },
        abandoned: {
          events: battle({ matchId: 'abandoned' }),
          meta: { status: 'abandoned' },
        },
        empty: { events: [] },
      }),
    );
    expect(result.clean).toBe(false);
    expect(reasons(result)).toEqual([
      ['abandoned', false, expect.stringMatching(/^unsupported-status/)],
      ['empty', false, expect.stringMatching(/^missing-events/)],
      ['mirror', false, expect.stringMatching(/^unsupported-hosted-mirror/)],
      ['orphan', false, expect.stringMatching(/^missing-metadata/)],
    ]);
  });

  it('refuses recorded dice that disagree with the recorded seed', async () => {
    const tampered = battle({ matchId: ACTIVE });
    const initiative = tampered.find(
      (event) => event.type === GameEventType.InitiativeRolled,
    );
    const { rolls } = initiative!.payload as unknown as { rolls: number[] };
    expect(rolls.length).toBeGreaterThanOrEqual(4);
    rolls[0] = (rolls[0] % 6) + 1;
    const result = await verify(
      await snapshotWith({ [ACTIVE]: { events: tampered } }),
    );
    expect(reasons(result)).toEqual([
      [ACTIVE, false, expect.stringMatching(/^unresolved-provenance: dice/)],
    ]);
  });

  it('refuses a unit the installed catalog cannot rehydrate', async () => {
    const events = battle({ matchId: ACTIVE });
    const opening = events[0];
    expect(opening.type).toBe(GameEventType.GameCreated);
    const payload = opening.payload as unknown as {
      units: { unitRef: string }[];
    };
    const renamed = [
      {
        ...opening,
        payload: {
          ...payload,
          units: payload.units.map((unit, i) =>
            i === 1 ? { ...unit, unitRef: 'no-such-mech-x1' } : unit,
          ),
        },
      },
      ...events.slice(1),
    ] as IGameEvent[];
    const result = await verify(
      await snapshotWith({ [ACTIVE]: { events: renamed } }),
    );
    expect(reasons(result)).toEqual([
      [ACTIVE, false, expect.stringMatching(/^missing-units: /)],
    ]);
    expect(result.checks[0].reason).toContain('opponent-1');
  });

  it('refuses an assigned construction, whose bytes the copy does not hold', async () => {
    const events = battle({ matchId: ACTIVE, campaignId: 'camp-1' });
    const opening = events[0].payload as unknown as {
      units: { id: string; unitRef: string }[];
    };
    const assigned: readonly IAssignedCatalogUnit[] = [
      {
        sessionUnitId: opening.units[0].id,
        unit: {
          unitId: 'roster-1',
          unitRef: opening.units[0].unitRef,
          unitSource: 'canonical',
        },
        digest: 'a'.repeat(64),
      },
    ];
    const result = await verify(
      await snapshotWith({
        [ACTIVE]: { events, meta: { assignedCatalogUnits: assigned } },
      }),
    );
    expect(reasons(result)).toEqual([
      [
        ACTIVE,
        false,
        `unresolved-provenance: assigned construction for [${opening.units[0].id}] is held only in the campaign store`,
      ],
    ]);
  });

  describe('with the explicit campaign copy', () => {
    const CAMPAIGN = 'camp-1';
    const ATLAS = 'atlas-as7-d';
    const PLAYER_SLOT = `player-1-${ATLAS}`;
    let dir: string;
    let campaign: Database.Database;

    /** The catalog Atlas as launched in this campaign: one more walk MP. */
    function assignedAtlas(walk = 4): IFullUnit {
      const catalogAtlas = getNodeCanonicalUnitService().getByIdSync(ATLAS);
      if (!catalogAtlas) throw new Error('catalog lacks the Atlas');
      const copy = JSON.parse(JSON.stringify(catalogAtlas)) as IFullUnit & {
        movement: { walk: number };
      };
      copy.movement = { ...copy.movement, walk };
      return copy;
    }

    interface IRow {
      readonly campaignId: string;
      readonly unitId: string;
      readonly design: IFullUnit;
      /** Rewrite the copy's bytes after the assignment, or drop the copy. */
      readonly tamper?: 'edited' | 'partial';
    }

    /**
     * A campaign SQLite file written through the construction owner, then
     * reopened read-only: the handle the cutover coordinator passes.
     */
    function campaignCopy(rows: readonly IRow[]): Record<string, string> {
      dir = mkdtempSync(join(tmpdir(), 'browser-assigned-'));
      const path = join(dir, 'campaign.db');
      const service = new SQLiteService({ path, maxVersionHistory: 5 });
      service.initialize();
      const db = service.getDatabase();
      const digests: Record<string, string> = {};
      for (const row of rows) {
        writeCampaignUnitConstruction(db, {
          campaignId: row.campaignId,
          unitId: row.unitId,
          unitRef: ATLAS,
          unitSource: 'canonical',
          data: JSON.stringify(row.design),
        });
        const verified = readVerifiedAssignment(db, row.campaignId, row.unitId);
        if (!verified) throw new Error('assignment not recorded');
        digests[`${row.campaignId}/${row.unitId}`] = verified.digest;
        if (row.tamper === undefined) continue;
        const where = 'WHERE campaign_id = ? AND unit_id = ?';
        const stored = db
          .prepare(`SELECT * FROM campaign_unit_construction ${where}`)
          .get(row.campaignId, row.unitId) as Record<string, unknown>;
        db.prepare(`DELETE FROM campaign_unit_construction ${where}`).run(
          row.campaignId,
          row.unitId,
        );
        if (row.tamper === 'edited')
          db.prepare(
            `INSERT INTO campaign_unit_construction
               (campaign_id, unit_id, unit_ref, unit_source, source_version, data, digest)
             VALUES (@campaign_id, @unit_id, @unit_ref, @unit_source, @source_version, @data, @digest)`,
          ).run({
            ...stored,
            data: JSON.stringify(assignedAtlas(5)),
          });
      }
      service.close();
      campaign = new Database(path, { readonly: true, fileMustExist: true });
      return digests;
    }

    const assignment = (
      digest: string,
      overrides: Partial<IAssignedCatalogUnit> = {},
      unit: Partial<IAssignedCatalogUnit['unit']> = {},
    ): IAssignedCatalogUnit => ({
      sessionUnitId: PLAYER_SLOT,
      unit: {
        unitId: 'roster-1',
        unitRef: ATLAS,
        unitSource: 'canonical',
        ...unit,
      },
      digest,
      ...overrides,
    });

    /** Today's catalog Atlas differs from the copy, and nothing global is open. */
    function changeCatalog(): jest.SpyInstance {
      const catalog = getNodeCanonicalUnitService();
      const real = catalog.getByIdSync;
      const changed = assignedAtlas(2);
      resetSQLiteService();
      return jest
        .spyOn(catalog, 'getByIdSync')
        .mockImplementation((id, options) =>
          id === ATLAS ? changed : real(id, options),
        );
    }

    afterEach(() => {
      campaign?.close();
      if (dir) rmSync(dir, { recursive: true, force: true });
      jest.restoreAllMocks();
    });

    it("resumes an assigned built-in on its copied construction, not today's catalog", async () => {
      const copy = assignedAtlas();
      const digests = campaignCopy([
        { campaignId: CAMPAIGN, unitId: 'roster-1', design: copy },
      ]);
      const events = battle({
        matchId: ACTIVE,
        campaignId: CAMPAIGN,
        designs: [copy],
      });
      const snapshot = await snapshotWith({
        [ACTIVE]: {
          events,
          meta: {
            assignedCatalogUnits: [assignment(digests[`${CAMPAIGN}/roster-1`])],
          },
        },
      });
      changeCatalog();
      const adopt = jest.spyOn(InteractiveSession, 'fromLocalSessionWithUnits');
      const result = await verify(snapshot, { campaign });
      expect(reasons(result)).toEqual([[ACTIVE, true, undefined]]);
      expect(result.clean).toBe(true);
      // The proof binds the slot to the recorded copy's digest.
      expect(lastEvidence()[0]).toMatchObject({
        proof: 'seeded-recovery',
        assignedConstructions: {
          [PLAYER_SLOT]: digests[`${CAMPAIGN}/roster-1`],
        },
      });
      expect(adopt).toHaveBeenCalledTimes(1);
      const resumed = await (adopt.mock.results[0]
        .value as Promise<InteractiveSession>);
      expect(resumed.getMovementCapability(PLAYER_SLOT)?.walkMP).toBe(4);
      expect(
        resumed.getMovementCapability('opponent-1-marauder-mad-3r')?.walkMP,
      ).toBe(4);
      // The same copy without the campaign handle keeps the old refusal.
      expect(reasons(await verify(snapshot))).toEqual([
        [
          ACTIVE,
          false,
          `unresolved-provenance: assigned construction for [${PLAYER_SLOT}] is held only in the campaign store`,
        ],
      ]);
    });

    it('refuses missing, partial, edited and wrong assignments without a catalog fallback', async () => {
      const copy = assignedAtlas();
      const digests = campaignCopy([
        { campaignId: CAMPAIGN, unitId: 'roster-1', design: copy },
        {
          campaignId: 'camp-edited',
          unitId: 'roster-1',
          design: copy,
          tamper: 'edited',
        },
        {
          campaignId: 'camp-partial',
          unitId: 'roster-1',
          design: copy,
          tamper: 'partial',
        },
      ]);
      const good = digests[`${CAMPAIGN}/roster-1`];
      // Each stored case fails at the owner for its own reason.
      const read = (campaignId: string, unitId = 'roster-1') =>
        readAssignedDesign(
          campaignId,
          { unitId, unitRef: ATLAS, unitSource: 'canonical' },
          campaign,
        );
      expect(read(CAMPAIGN)).toMatchObject({ kind: 'bound', digest: good });
      expect(read(CAMPAIGN, 'roster-2')).toEqual({ kind: 'unbound' });
      expect(read('camp-other')).toEqual({ kind: 'unbound' });
      for (const tampered of ['camp-edited', 'camp-partial'])
        expect(read(tampered)).toEqual({
          kind: 'refused',
          message: 'Assigned design for roster-1 could not be verified.',
        });
      const log = (
        matchId: string,
        list: readonly IAssignedCatalogUnit[],
        campaignId = CAMPAIGN,
      ): ILogCase => ({
        events: battle({ matchId, campaignId, designs: [copy] }),
        meta: { assignedCatalogUnits: list },
      });
      const snapshot = await snapshotWith({
        'a-missing': log('a-missing', [
          assignment(good, {}, { unitId: 'roster-2' }),
        ]),
        'b-edited': log(
          'b-edited',
          [assignment(digests['camp-edited/roster-1'])],
          'camp-edited',
        ),
        'c-partial': log(
          'c-partial',
          [assignment(digests['camp-partial/roster-1'])],
          'camp-partial',
        ),
        'd-digest': log('d-digest', [assignment('b'.repeat(64))]),
        'e-slot': log('e-slot', [
          assignment(good, { sessionUnitId: 'opponent-1-marauder-mad-3r' }),
        ]),
        'f-ghost': log('f-ghost', [
          assignment(good, { sessionUnitId: 'player-9' }),
        ]),
        'g-twice': log('g-twice', [assignment(good), assignment(good)]),
        'h-empty': log('h-empty', []),
        'i-other-campaign': log(
          'i-other-campaign',
          [assignment(good)],
          'camp-other',
        ),
      });
      changeCatalog();
      const adopt = jest.spyOn(InteractiveSession, 'fromLocalSessionWithUnits');
      const result = await verify(snapshot, { campaign });
      expect(result.clean).toBe(false);
      expect(adopt).not.toHaveBeenCalled();
      const refused = (detail: string) =>
        `assigned-construction-refused: ${detail}`;
      const unverified = refused(
        `Cannot verify the assigned design for ${PLAYER_SLOT}.`,
      );
      expect(reasons(result)).toEqual([
        ['a-missing', false, unverified],
        ['b-edited', false, unverified],
        ['c-partial', false, unverified],
        ['d-digest', false, unverified],
        [
          'e-slot',
          false,
          refused('Invalid assigned design for opponent-1-marauder-mad-3r.'),
        ],
        ['f-ghost', false, refused('Invalid assigned design for player-9.')],
        [
          'g-twice',
          false,
          refused(`Invalid assigned design for ${PLAYER_SLOT}.`),
        ],
        [
          'h-empty',
          false,
          refused('Missing campaign identity for assigned design recovery.'),
        ],
        ['i-other-campaign', false, unverified],
      ]);
    });
  });

  it.each([undefined, SEED])(
    'refuses a legacy active log without recorded rules, even with seed %s',
    async (seed) => {
      const [first, ...tail] = historicalBattleEvents(
        battle({ matchId: ACTIVE }),
      );
      const opening =
        first.payload as import('@/types/gameplay').IGameCreatedPayload;
      const events = [
        seed === undefined
          ? first
          : {
              ...first,
              payload: { ...opening, config: { ...opening.config, seed } },
            },
        ...tail,
      ];
      const result = await verify(
        await snapshotWith({
          [ACTIVE]: { events },
        }),
      );
      expect(reasons(result)).toEqual([
        [
          ACTIVE,
          false,
          'unresolved-provenance: producer 2 lacks a verified rules and dice record',
        ],
      ]);
    },
  );

  it('refuses a log the gated reader does not admit', async () => {
    const events = battle({ matchId: ACTIVE });
    const foreign = [
      ...events.slice(0, -1),
      { ...events[events.length - 1], gameId: 'match-other' },
    ];
    const result = await verify(
      await snapshotWith({ [ACTIVE]: { events: foreign } }),
    );
    expect(reasons(result)).toEqual([
      [
        ACTIVE,
        false,
        expect.stringMatching(/^match-log-refused: .*wrong-match/),
      ],
    ]);
  });
});
