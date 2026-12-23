/**
 * Co-op launch and recovery from the server's stored assignments.
 *
 * A bound custom unit launches from its assigned copy after the library
 * deletes the design, and recovery keeps the recorded snapshot. A bound
 * built-in launches from its assigned copy after the catalog changes, and
 * recovery locates that copy through match metadata after the catalog
 * changes or drops it. A missing, changed, duplicated or corrupt record
 * refuses instead of falling back to today's catalog; only an explicitly
 * unbound unit or a match recorded without the metadata keeps the old path.
 *
 * @spec openspec/changes/preserve-design-and-campaign-unit-identity/specs/unit-entity-model/spec.md
 */

import Database from 'better-sqlite3';
import assert from 'node:assert/strict';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { IAdaptedUnit } from '@/engine/types';
import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { IAssignedCatalogUnit } from '@/types/campaign/AssignedDesign';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import { readAssignedDesign } from '@/services/campaignPersistence/readAssignedDesign';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { getUnitRepository } from '@/services/units/UnitRepository';

import atlasJson from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import { DurableMatchStore } from '../DurableMatchStore';
import { getMatchHostRegistry, MatchHostRegistry } from '../MatchHostRegistry';
import {
  CreatedSchema,
  launchedUnits,
  leftArm,
  openRevisionFixture,
  post,
  unbindAssignment,
  type IRevisionFixture,
} from './coopMissionCreate.revisionFixture';

const ATLAS = 'atlas-as7-d';
const atlas = atlasJson as unknown as IFullUnit;

/** Today's catalog after an edit: a different left arm and heat sinks. */
const editedAtlas = {
  ...atlas,
  armor: {
    ...atlasJson.armor,
    allocation: { ...atlasJson.armor.allocation, LEFT_ARM: 5 },
  },
  heatSinks: { type: 'SINGLE', count: 10 },
} as unknown as IFullUnit;

const original = adaptUnitFromData(atlas);
const edited = adaptUnitFromData(editedAtlas);

const builtInRoster = () => ({
  // The wizard writes a placeholder version for built-in roster entries.
  host: [{ unitId: 'unit-atlas', unitRef: ATLAS, sourceVersion: 1 }],
  guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
});

/** Serve `replacement` (or nothing) for the Atlas from the disk catalog. */
function editNodeCatalog(replacement: IFullUnit | null): void {
  const catalog = getNodeCanonicalUnitService();
  const read = catalog.getByIdSync;
  jest
    .spyOn(catalog, 'getByIdSync')
    .mockImplementation((id, options) =>
      id === ATLAS ? replacement : read(id, options),
    );
}

function editFetchCatalog(fixture: IRevisionFixture): void {
  fixture.onCatalogRead = (data) =>
    (data as { id?: unknown }).id === ATLAS ? editedAtlas : data;
}

function journalUnits(host: unknown): ReadonlyMap<string, IAdaptedUnit> {
  const seeds = host as {
    journalPlayerUnits: readonly IAdaptedUnit[];
    journalOpponentUnits: readonly IAdaptedUnit[];
  };
  return new Map(
    [...seeds.journalPlayerUnits, ...seeds.journalOpponentUnits].map((unit) => [
      unit.id,
      unit,
    ]),
  );
}

async function launch(fixture: IRevisionFixture): Promise<string> {
  const response = await post(fixture.request, fixture.host);
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return CreatedSchema.parse(response.body).matchId;
}

/** A restart: a fresh store connection and registry over the same files. */
async function recoverAfterRestart<T>(
  fixture: IRevisionFixture,
  matchId: string,
  inspect: (
    recovered: Awaited<ReturnType<MatchHostRegistry['recoverActiveMatches']>>,
    registry: MatchHostRegistry,
    store: DurableMatchStore,
  ) => T,
): Promise<T> {
  const reopened = new DurableMatchStore({ path: fixture.matchPath });
  const registry = new MatchHostRegistry({ store: reopened });
  try {
    return inspect(await registry.recoverActiveMatches(), registry, reopened);
  } finally {
    await registry.closeMatch(matchId);
    reopened.close();
  }
}

function rewriteMeta(
  fixture: IRevisionFixture,
  matchId: string,
  edit: (coopMission: Record<string, unknown>) => void,
): void {
  const db = new Database(fixture.matchPath);
  try {
    const row = db
      .prepare('SELECT meta_json FROM mp_matches WHERE match_id = ?')
      .get(matchId) as { meta_json: string };
    const meta = JSON.parse(row.meta_json) as {
      coopMission: Record<string, unknown>;
    };
    edit(meta.coopMission);
    db.prepare('UPDATE mp_matches SET meta_json = ? WHERE match_id = ?').run(
      JSON.stringify(meta),
      matchId,
    );
  } finally {
    db.close();
  }
}

function recorded(meta: Record<string, unknown>): IAssignedCatalogUnit[] {
  return meta.assignedCatalogUnits as IAssignedCatalogUnit[];
}

/** Another valid construction recorded for the same roster identity. */
function replaceAtlasAssignment(campaignId: string): void {
  unbindAssignment(campaignId, 'unit-atlas');
  writeCampaignUnitConstruction(getSQLiteService().getDatabase(), {
    campaignId,
    unitId: 'unit-atlas',
    unitRef: ATLAS,
    unitSource: 'canonical',
    data: JSON.stringify(editedAtlas),
  });
}

/** Rows are write-once, so re-insert edited bytes under the old digest. */
function corruptAtlasAssignment(campaignId: string): void {
  const db = getSQLiteService().getDatabase();
  const row = db
    .prepare(
      'SELECT * FROM campaign_unit_construction WHERE campaign_id = ? AND unit_id = ?',
    )
    .get(campaignId, 'unit-atlas') as Record<string, unknown>;
  unbindAssignment(campaignId, 'unit-atlas');
  db.prepare(
    'INSERT INTO campaign_unit_assignment (campaign_id, unit_id, digest) VALUES (?, ?, ?)',
  ).run(campaignId, 'unit-atlas', row.digest);
  db.prepare(
    `INSERT INTO campaign_unit_construction
       (campaign_id, unit_id, unit_ref, unit_source, source_version, data, digest)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    campaignId,
    'unit-atlas',
    row.unit_ref,
    row.unit_source,
    row.source_version,
    JSON.stringify(editedAtlas),
    row.digest,
  );
}

function assignmentDigest(campaignId: string, unitId: string, unitRef: string) {
  const result = readAssignedDesign(campaignId, {
    unitId,
    unitRef,
    unitSource: 'canonical',
  });
  assert.equal(result.kind, 'bound');
  return result.digest;
}

describe('co-op launch and recovery from stored assignments', () => {
  let fixture: IRevisionFixture | undefined;

  afterEach(async () => {
    await fixture?.close();
    fixture = undefined;
    jest.restoreAllMocks();
  });

  it('launches a bound custom unit after the library deletes its design and recovers the recorded snapshot', async () => {
    fixture = await openRevisionFixture((designId) => ({
      host: [{ unitId: 'unit-v1', unitRef: designId, sourceVersion: 1 }],
      guest: [{ unitId: 'unit-guest', unitRef: 'marauder-mad-3r' }],
    }));
    assert.ok(getUnitRepository().delete(fixture.designId).success);

    const matchId = await launch(fixture);
    const launched = await launchedUnits(fixture.store, matchId);
    expect(leftArm(launched.get('unit-v1'))).toBe(30);
    const meta = await fixture.store.getMatchMeta(matchId);
    // Custom recovery keeps the recorded snapshot; only built-ins are listed.
    expect(
      recorded(meta.coopMission as never).map((unit) => unit.sessionUnitId),
    ).toEqual(['unit-guest']);

    await recoverAfterRestart(fixture, matchId, (recovery, registry) => {
      expect(recovery.failed).toBe(0);
      const host = registry.get(matchId);
      assert.ok(host);
      const units = new Map(
        host.getSessionForTests().units.map((unit) => [unit.id, unit]),
      );
      expect(leftArm(units.get('unit-v1'))).toBe(30);
    });
  });

  it('launches and recovers bound built-ins from their assigned copies after the catalog changes', async () => {
    fixture = await openRevisionFixture(builtInRoster);
    const { campaignId } = fixture;
    editFetchCatalog(fixture);
    editNodeCatalog(editedAtlas);

    const matchId = await launch(fixture);
    const launched = await launchedUnits(fixture.store, matchId);
    expect(launched.get('unit-atlas')?.heatSinks).toBe(original.heatSinks);
    expect(launched.get('unit-atlas')?.heatSinks).not.toBe(edited.heatSinks);
    const live = journalUnits(getMatchHostRegistry().get(matchId));
    expect(live.get('unit-atlas')?.armor).toEqual(original.armor);

    // Identity and digest for each bound player built-in; no construction.
    await fixture.store.updateMatchMeta(matchId, {
      config: (await fixture.store.getMatchMeta(matchId)).config,
    });
    const reopened = new DurableMatchStore({ path: fixture.matchPath });
    const stored = (await reopened.getMatchMeta(matchId)).coopMission;
    reopened.close();
    expect(stored?.assignedCatalogUnits).toEqual([
      {
        sessionUnitId: 'unit-atlas',
        unit: { unitId: 'unit-atlas', unitRef: ATLAS, unitSource: 'canonical' },
        digest: assignmentDigest(campaignId, 'unit-atlas', ATLAS),
      },
      {
        sessionUnitId: 'unit-guest',
        unit: {
          unitId: 'unit-guest',
          unitRef: 'marauder-mad-3r',
          unitSource: 'canonical',
        },
        digest: assignmentDigest(campaignId, 'unit-guest', 'marauder-mad-3r'),
      },
    ]);
    expect(JSON.stringify(stored)).not.toContain('"armor"');

    await recoverAfterRestart(fixture, matchId, (recovery, registry) => {
      expect(recovery.failed).toBe(0);
      const units = journalUnits(registry.get(matchId));
      expect(units.get('unit-atlas')?.armor).toEqual(original.armor);
    });
  });

  it('recovers a bound built-in after the catalog removes it', async () => {
    fixture = await openRevisionFixture(builtInRoster);
    const matchId = await launch(fixture);
    editNodeCatalog(null);
    await recoverAfterRestart(fixture, matchId, (recovery, registry) => {
      expect(recovery.failed).toBe(0);
      const host = registry.get(matchId);
      const units = journalUnits(host);
      expect(units.get('unit-atlas')?.armor).toEqual(original.armor);
      // The engine session the host serves carries the unit too.
      const { session } = host as unknown as { session: InteractiveSession };
      expect(session.getMovementCapability('unit-atlas')).not.toBeNull();
      expect(session.getUnitWeapons('unit-atlas').length).toBeGreaterThan(0);
    });
  });

  it.each([
    [
      'the assignment is removed',
      (f: IRevisionFixture) => unbindAssignment(f.campaignId, 'unit-atlas'),
    ],
    [
      'the assignment fails its digest',
      (f: IRevisionFixture) => corruptAtlasAssignment(f.campaignId),
    ],
    [
      'another construction replaces the assignment',
      (f: IRevisionFixture) => replaceAtlasAssignment(f.campaignId),
    ],
    [
      'the recorded digest changes',
      (f: IRevisionFixture, matchId: string) =>
        rewriteMeta(f, matchId, (mission) => {
          recorded(mission)[0] = {
            ...recorded(mission)[0],
            digest: 'f'.repeat(64),
          };
        }),
    ],
    [
      'a recorded unit is duplicated',
      (f: IRevisionFixture, matchId: string) =>
        rewriteMeta(f, matchId, (mission) => {
          mission.assignedCatalogUnits = [
            ...recorded(mission),
            recorded(mission)[0],
          ];
        }),
    ],
    [
      'a recorded unit is malformed',
      (f: IRevisionFixture, matchId: string) =>
        rewriteMeta(f, matchId, (mission) => {
          mission.assignedCatalogUnits = [
            { ...recorded(mission)[0], unit: null },
          ];
        }),
    ],
    [
      'the record is not a list',
      (f: IRevisionFixture, matchId: string) =>
        rewriteMeta(f, matchId, (mission) => {
          mission.assignedCatalogUnits = { 0: recorded(mission)[0] };
        }),
    ],
    [
      'a record names no launched unit',
      (f: IRevisionFixture, matchId: string) =>
        rewriteMeta(f, matchId, (mission) => {
          mission.assignedCatalogUnits = [
            ...recorded(mission),
            {
              ...recorded(mission)[0],
              sessionUnitId: 'unit-ghost',
              unit: { ...recorded(mission)[0].unit, unitId: 'unit-ghost' },
            },
          ];
        }),
    ],
    [
      'a record names another design',
      (f: IRevisionFixture, matchId: string) =>
        rewriteMeta(f, matchId, (mission) => {
          const [atlasRecord, guestRecord] = recorded(mission);
          mission.assignedCatalogUnits = [
            {
              ...atlasRecord,
              unit: { ...guestRecord.unit, unitId: 'unit-atlas' },
            },
            guestRecord,
          ];
        }),
    ],
  ] as const)(
    'refuses recovery instead of reading the catalog when %s',
    async (_label, tamper) => {
      fixture = await openRevisionFixture(builtInRoster);
      const matchId = await launch(fixture);
      tamper(fixture, matchId);
      await recoverAfterRestart(fixture, matchId, (recovery, registry) => {
        expect(recovery.failed).toBe(1);
        expect(registry.get(matchId)).toBeNull();
      });
    },
  );

  it('keeps the catalog path for a match recorded without assigned units', async () => {
    fixture = await openRevisionFixture(builtInRoster);
    const matchId = await launch(fixture);
    rewriteMeta(fixture, matchId, (mission) => {
      delete mission.assignedCatalogUnits;
    });
    editNodeCatalog(editedAtlas);
    await recoverAfterRestart(fixture, matchId, (recovery, registry) => {
      expect(recovery.failed).toBe(0);
      const units = journalUnits(registry.get(matchId));
      expect(units.get('unit-atlas')?.armor).toEqual(edited.armor);
    });
  });

  it('launches an explicitly unbound legacy unit through the catalog and records nothing for it', async () => {
    fixture = await openRevisionFixture(builtInRoster);
    unbindAssignment(fixture.campaignId, 'unit-atlas');
    const matchId = await launch(fixture);
    const meta = await fixture.store.getMatchMeta(matchId);
    expect(
      recorded(meta.coopMission as never).map((unit) => unit.sessionUnitId),
    ).toEqual(['unit-guest']);
  });

  it.each([
    [
      'fails its digest',
      (campaignId: string) => corruptAtlasAssignment(campaignId),
    ],
    [
      'names another design',
      (campaignId: string) => {
        unbindAssignment(campaignId, 'unit-atlas');
        writeCampaignUnitConstruction(getSQLiteService().getDatabase(), {
          campaignId,
          unitId: 'unit-atlas',
          unitRef: 'marauder-mad-3r',
          unitSource: 'canonical',
          data: JSON.stringify(
            getNodeCanonicalUnitService().getByIdSync('marauder-mad-3r'),
          ),
        });
      },
    ],
  ] as const)(
    'refuses launch before any match write when the assignment %s',
    async (_label, tamper) => {
      fixture = await openRevisionFixture(builtInRoster);
      tamper(fixture.campaignId);
      const before = fixture.census();
      const response = await post(fixture.request, fixture.host);
      expect(response.status).toBe(409);
      expect(response.body).toMatchObject({
        code: 'COOP_MISSION_UNIT_NOT_READY',
      });
      expect(fixture.census()).toEqual(before);
    },
  );

  it.each([
    ['replaced', replaceAtlasAssignment],
    [
      'removed',
      (campaignId: string) => unbindAssignment(campaignId, 'unit-atlas'),
    ],
  ] as const)(
    'rechecks the assignment before writing when it is %s during catalog IO',
    async (_label, tamper) => {
      const opened = await openRevisionFixture(builtInRoster);
      fixture = opened;
      let tampered = false;
      opened.onCatalogRead = (data) => {
        if (!tampered) {
          tampered = true;
          tamper(opened.campaignId);
        }
        return data;
      };
      const before = opened.census();
      const response = await post(opened.request, opened.host);
      expect(tampered).toBe(true);
      expect(response.status).toBe(409);
      expect(opened.census()).toEqual(before);
    },
  );
});
