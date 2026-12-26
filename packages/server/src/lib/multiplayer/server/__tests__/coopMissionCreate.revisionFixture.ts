/**
 * Shared fixture for co-op launches of assigned designs: a library design
 * with three saved revisions, a server-persisted campaign roster (which
 * captures each unit's assigned construction) and a registered vessel.
 */

import type { NextApiRequest, NextApiResponse } from 'next';

import { createMocks } from 'node-mocks-http';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { z } from 'zod';

import type { ICampaignAuthoritativeState } from '@/types/campaign/CampaignSync';
import type { IPilotSkills } from '@/types/pilot';

import { _resetRateLimitBucketsForTests } from '@/lib/api/security';
import {
  appendCampaignGenesis,
  authoritativeStateFromSerializedCampaign,
} from '@/lib/campaign/authority/campaignSourceGenesis';
import {
  fieldedUnitTable,
  fieldedVehicleTable,
} from '@/lib/campaign/factionUnitTables';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { toughnessScore } from '@/lib/campaign/personnel/toughness';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { _resetDefaultPlayerStore } from '@/lib/multiplayer/server/InMemoryPlayerStore';
import handler from '@/pages/api/multiplayer/matches';
import { writeCampaignMigrationMarker } from '@/services/campaignPersistence/CampaignMigrationMarkerStore';
import { saveCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { resetCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { resetNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import {
  getUnitRepository,
  resetUnitRepository,
} from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import {
  GameEventType,
  type IGameCreatedPayload,
  type IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';

import atlas from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import {
  _resetCampaignHostRegistry,
  getCampaignHostRegistry,
} from '../CampaignHostRegistry';
import { DurableMatchStore } from '../DurableMatchStore';
import {
  _resetDefaultMatchStore,
  _setDefaultMatchStoreForTests,
} from '../getDefaultMatchStore';
import {
  _resetMatchHostRegistry,
  getMatchHostRegistry,
} from '../MatchHostRegistry';
import {
  acceptFixtureParticipation,
  reviewFixtureRules,
  FIXTURE_AT,
  fixtureIdentity,
  missionRequest,
  vesselRequest,
} from './coopMissionCreate.fixture';
import { countDurableRows } from './coopMissionCreate.harness';

/** LEFT_ARM armor by library version: v1 30, v2 10, v3 (latest) 20. */
export const ARMOR_BY_VERSION = [30, 10, 20] as const;

export interface IRosterSeed {
  readonly unitId: string;
  readonly unitRef: string;
  readonly sourceVersion?: number;
  /** The pilot's campaign fatigue; any value turns the option on. */
  readonly fatigue?: number;
  /** The pilot's Toughness score; any value turns the option on. */
  readonly toughness?: number;
  /** The pilot is a recruit with this offer data and no record yet. */
  readonly recruit?: IPilotSkills & {
    readonly abilityIds?: readonly string[];
  };
  /** Gives the unit limits, as an older save has them: a trade, no seats. */
  readonly crewRole?: CampaignPersonnelRole;
  /** The pilot has `crewRole` as a second trade, at these values; turns the option on. */
  readonly tradeSkills?: Readonly<Record<string, number>>;
  /** Offer data of the unit's further crew; their ids are `crew-<unit>-<n>`. */
  readonly crew?: readonly IPilotSkills[];
}

const crewId = (unitId: string, index: number) => `crew-${unitId}-${index}`;

export function libraryPayload(leftArm: number): Record<string, unknown> {
  return {
    ...atlas,
    id: 'forged-inner-id',
    armor: {
      ...atlas.armor,
      allocation: { ...atlas.armor.allocation, LEFT_ARM: leftArm },
    },
  };
}

function createLibraryDesign(): string {
  const [first, ...later] = ARMOR_BY_VERSION;
  const created = getUnitRepository().create({
    chassis: 'Atlas',
    variant: 'AS7-COOP-REVISION',
    data: libraryPayload(first),
  });
  if (!created.success || !created.data) throw new Error('create failed');
  for (const armor of later) {
    assert.ok(
      getUnitRepository().update(created.data.id, {
        data: libraryPayload(armor),
      }).success,
    );
  }
  return created.data.id;
}

async function seedCampaign(
  campaignId: string,
  host: readonly IRosterSeed[],
  guest: readonly IRosterSeed[],
): Promise<ICampaignAuthoritativeState> {
  const populated = buildPopulatedCampaign();
  const tough = [...host, ...guest].filter((u) => u.toughness !== undefined);
  const base = {
    ...populated,
    id: campaignId,
    options: { ...populated.options, useToughness: tough.length > 0 },
  };
  // The score comes from the campaign's seed, so look for a seed that gives it.
  const seed = Array.from({ length: 5000 }, (_, rngSeed) => rngSeed).find(
    (rngSeed) =>
      tough.every(
        ({ unitId, toughness }) =>
          toughnessScore({ ...base, rngSeed }, `pilot-${unitId}`) === toughness,
      ),
  );
  assert.ok(seed !== undefined);
  const template = Array.from(base.forces.values())[0];
  assert.ok(template);
  const campaign = {
    ...base,
    ...(tough.length > 0 && { rngSeed: seed }),
    options: {
      ...base.options,
      useTradeSkills: [...host, ...guest].some((u) => u.tradeSkills),
      useFatigue: [...host, ...guest].some((u) => u.fatigue !== undefined),
    },
    unitMaxStates: {
      ...base.unitMaxStates,
      ...Object.fromEntries(
        [...host, ...guest].flatMap(({ unitId, crewRole }) =>
          crewRole
            ? [
                [
                  unitId,
                  {
                    unitId,
                    maxArmorPerLocation: {},
                    maxStructurePerLocation: {},
                    maxAmmoPerBin: {},
                    crewRole,
                  },
                ],
              ]
            : [],
        ),
      ),
    },
    rootForceId: 'force-host',
    forces: new Map([
      [
        'force-host',
        { ...template, id: 'force-host', unitIds: host.map((u) => u.unitId) },
      ],
      [
        'force-guest',
        {
          ...template,
          id: 'force-guest',
          unitIds: guest.map((u) => u.unitId),
        },
      ],
    ]),
  };
  const units = [...host, ...guest];
  const envelope = buildSerializedCampaign(campaign, 'revision-fixture', 0, {
    campaignId,
    units: units.map((unit) => ({
      unitId: unit.unitId,
      unitRef: unit.unitRef,
      unitSource: unit.unitRef.startsWith('custom-')
        ? ('custom' as const)
        : ('canonical' as const),
      ...(unit.sourceVersion === undefined
        ? {}
        : { sourceVersion: unit.sourceVersion }),
      unitName: unit.unitId.replace('unit-', 'Mech '),
      pilotId: `pilot-${unit.unitId}`,
      ...(unit.crew && {
        crewIds: unit.crew.map((_, index) => crewId(unit.unitId, index)),
      }),
      chassisVariant: 'Fixture',
      readiness: 'Ready',
    })),
    pilots: units
      .flatMap(({ crew = [], ...unit }) => [
        { ...unit, pilotId: `pilot-${unit.unitId}` },
        ...crew.map((recruit, index) => ({
          unitId: unit.unitId,
          fatigue: undefined,
          tradeSkills: undefined,
          crewRole: undefined,
          recruit,
          pilotId: crewId(unit.unitId, index),
        })),
      ])
      .map(({ unitId, recruit, fatigue, pilotId, tradeSkills, crewRole }) => ({
        pilotId,
        ...(tradeSkills && { tradeSkills, secondaryRole: crewRole }),
        ...(fatigue === undefined ? {} : { fatigue }),
        ...(recruit ? { statblockData: { name: unitId, ...recruit } } : {}),
        pilotName: unitId,
        status: CampaignPilotStatus.Active,
        primaryRole: CampaignPersonnelRole.PILOT,
        rankIndex: 0,
        wounds: 0,
        recoveryTime: 0,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        hireDate: '3025-01-01T00:00:00.000Z',
      })),
    missions: [],
    activeMissionId: null,
    missionCount: 0,
  });
  assert.equal(saveCampaign(envelope, 0).kind, 'ok');
  const genesis = await appendCampaignGenesis(
    new SQLiteEventJournal(getSQLiteService().getDatabase(), () => FIXTURE_AT),
    writeCampaignMigrationMarker,
    { envelope, occurredAt: FIXTURE_AT },
  );
  assert.equal(genesis.kind, 'genesis-appended');
  return authoritativeStateFromSerializedCampaign(envelope);
}

export async function post(
  body: unknown,
  identity: ReturnType<typeof fixtureIdentity>,
): Promise<{ readonly status: number; readonly body: unknown }> {
  _resetRateLimitBucketsForTests();
  const { req, res } = createMocks<NextApiRequest, NextApiResponse>({
    method: 'POST',
    headers: {
      host: '127.0.0.1:3639',
      authorization: `Bearer ${identity.wireToken}`,
    },
  });
  req.body = body;
  await handler(req, res);
  return { status: res.statusCode, body: res._getJSONData() as unknown };
}

/** Rewrites one catalog file the fetch catalog serves, by unit id. */
export type CatalogRead = (data: unknown) => unknown;

export interface IRevisionFixture {
  readonly campaignId: string;
  readonly designId: string;
  readonly matchPath: string;
  readonly store: DurableMatchStore;
  readonly host: ReturnType<typeof fixtureIdentity>;
  readonly request: ReturnType<typeof missionRequest>;
  readonly census: () => ReturnType<typeof countDurableRows>;
  /** Runs on every fetch-catalog read; may rewrite the served JSON. */
  onCatalogRead: CatalogRead;
  readonly close: () => Promise<void>;
}

/**
 * Seeds the library, the persisted roster and a registered co-op vessel.
 * `registerState` may rewrite the client-supplied registration state,
 * which the server must not trust for versions.
 */
export async function openRevisionFixture(
  roster: (designId: string) => {
    readonly host: readonly IRosterSeed[];
    readonly guest: readonly IRosterSeed[];
  },
  registerState: (
    state: ICampaignAuthoritativeState,
  ) => ICampaignAuthoritativeState = (state) => state,
): Promise<IRevisionFixture> {
  const root = path.join(tmpdir(), `coop-revision-${randomUUID()}`);
  const matchPath = path.join(root, 'matches.db');
  await mkdir(root);
  resetSQLiteService();
  resetUnitRepository();
  resetVersionRepository();
  resetCanonicalUnitService();
  resetNodeCanonicalUnitService();
  _resetDefaultMatchStore();
  _resetCampaignHostRegistry();
  _resetMatchHostRegistry();
  _resetDefaultPlayerStore();
  getSQLiteService({ path: path.join(root, 'campaign.db') }).initialize();
  const store = new DurableMatchStore({ path: matchPath });
  _setDefaultMatchStoreForTests(store);
  const host = fixtureIdentity();
  const guest = fixtureIdentity();
  const hooks: { onCatalogRead: CatalogRead } = {
    onCatalogRead: (data) => data,
  };
  const originalFetch = globalThis.fetch;
  const catalogFetch = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.href
            : input.url;
      const pathname = new URL(url, 'http://localhost').pathname;
      assert.ok(pathname.startsWith('/data/'));
      const data = hooks.onCatalogRead(
        JSON.parse(
          await readFile(
            path.join(process.cwd(), 'public', decodeURIComponent(pathname)),
            'utf8',
          ),
        ),
      );
      return { ...(await originalFetch(input, init)), json: async () => data };
    });
  const close = async () => {
    for (const meta of await store.listMatches()) {
      await getMatchHostRegistry().closeMatch(meta.matchId);
    }
    _resetMatchHostRegistry();
    _resetCampaignHostRegistry();
    _resetDefaultMatchStore();
    _resetDefaultPlayerStore();
    store.close();
    resetVersionRepository();
    resetUnitRepository();
    resetCanonicalUnitService();
    resetNodeCanonicalUnitService();
    resetSQLiteService();
    catalogFetch.mockRestore();
    await rm(root, { recursive: true, force: true, maxRetries: 3 });
  };
  try {
    const designId = createLibraryDesign();
    const seeds = roster(designId);
    const campaignId = `revision-${randomUUID()}`;
    const state = await seedCampaign(campaignId, seeds.host, seeds.guest);
    const vessel = vesselRequest(registerState(state));
    const registered = await post(vessel, host);
    assert.equal(registered.status, 201, JSON.stringify(registered.body));
    const { matchId } = z
      .object({ matchId: z.string() })
      .parse(registered.body);
    const entry = getCampaignHostRegistry().get(matchId);
    assert.ok(entry);
    await acceptFixtureParticipation(entry, [
      { playerId: host.playerId, forceId: 'force-host', choice: 'deploy' },
      { playerId: guest.playerId, forceId: 'force-guest', choice: 'deploy' },
    ]);
    await reviewFixtureRules(entry, [guest.playerId]);
    return {
      campaignId,
      designId,
      matchPath,
      store,
      host,
      request: missionRequest(entry),
      census: () => countDurableRows(matchPath),
      get onCatalogRead() {
        return hooks.onCatalogRead;
      },
      set onCatalogRead(read: CatalogRead) {
        hooks.onCatalogRead = read;
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}

/** Removes a unit's assignment, as on a roster saved before assignments. */
export function unbindAssignment(campaignId: string, unitId: string): void {
  const db = getSQLiteService().getDatabase();
  for (const table of [
    'campaign_unit_construction',
    'campaign_unit_assignment',
  ]) {
    db.prepare(
      `DELETE FROM ${table} WHERE campaign_id = ? AND unit_id = ?`,
    ).run(campaignId, unitId);
  }
}

export function leftArm(unit: IGameUnit | undefined): number | undefined {
  const definition = unit?.customUnitDefinition;
  if (definition?.unitType !== 'BattleMech') return undefined;
  const points = definition.armor.allocation.LEFT_ARM;
  assert.ok(typeof points === 'number', 'Expected numeric left arm armor');
  return points;
}

export async function launchedUnits(
  store: DurableMatchStore,
  matchId: string,
): Promise<ReadonlyMap<string, IGameUnit>> {
  const created = (await store.getEvents(matchId)).find(
    (event) => event.type === GameEventType.GameCreated,
  );
  assert.ok(created);
  const payload = created.payload as IGameCreatedPayload;
  return new Map(payload.units.map((unit) => [unit.id, unit]));
}

/**
 * What these enemies counted for when they were drawn: 'Mechs, vehicles and
 * the troops in them. An ordinary enemy, without a rating or air support.
 */
export function drawnBV(
  enemies: readonly Pick<IGameUnit, 'unitRef'>[],
  faction: string,
  year: number,
): number {
  const table = [
    fieldedUnitTable(faction, year),
    ...(['vehicles', 'infantry', 'battleArmor'] as const).map((kind) =>
      fieldedVehicleTable(faction, year, undefined, kind),
    ),
  ].flatMap(({ entries }) => entries);
  return enemies.reduce((sum, { unitRef }) => {
    const entry = table.find(({ sourceUnitId }) => sourceUnitId === unitRef);
    assert.ok(entry, `${unitRef} is not a ${faction} unit`);
    return sum + entry.bv;
  }, 0);
}

export const CreatedSchema = z.object({ matchId: z.string() });
