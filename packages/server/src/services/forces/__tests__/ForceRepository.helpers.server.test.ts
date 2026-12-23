let bvOverride: (() => number) | null = null;

jest.mock('@/utils/construction/bvAdapter', () => {
  const actual = jest.requireActual<
    typeof import('@/utils/construction/bvAdapter')
  >('@/utils/construction/bvAdapter');
  return {
    ...actual,
    calculateUnitBV: (source: unknown) =>
      bvOverride ? bvOverride() : actual.calculateUnitBV(source),
  };
});

import {
  createInProcessApiFetch,
  initializeInProcessApiDatabase,
} from '@/lib/campaign/fastForward/inProcessApiRouter';
import { writeCampaignUnitConstruction } from '@/services/campaignPersistence/CampaignUnitConstructionStore';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { mapToVehicleState } from '@/services/units/unitLoaderService/vehicleMapping';
import { UnitContract } from '@/types/contracts';
import { ForceType, type IForce } from '@/types/force';
import { Era } from '@/types/temporal/Era';
import { createDefaultInfantryState } from '@/unit-editor/infantryState';
import * as bvAdapter from '@/utils/construction/bvAdapter';
import { mapInfantryDefinition } from '@/utils/construction/infantry/libraryMapping';
import {
  serializeCustomSmallUnitState,
  serializeCustomVehicleState,
} from '@/utils/serialization/CustomUnitSerializer';

import { getForceRepository, resetForceRepository } from '../ForceRepository';
import { resolveNodeCanonicalUnitStats } from '../ForceRepository.helpers.server';
import { resetForceService } from '../ForceService';

const catalog = getNodeCanonicalUnitService();

function loadCatalogUnit(ref: string) {
  const unit = catalog.getByIdSync(ref);
  if (!unit) throw new Error(`Missing catalog fixture: ${ref}`);
  return unit;
}

async function assignSlotViaApi(
  assignmentId: string,
  body: {
    readonly unitId: string;
    readonly rosterUnitId?: string;
    readonly campaignId?: string;
  },
): Promise<void> {
  const response = await createInProcessApiFetch()(
    `/api/forces/assignments/${assignmentId}`,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
  expect(response.ok).toBe(true);
}

async function fetchForceViaApi(forceId: string): Promise<{
  readonly status: number;
  readonly ok: boolean;
  readonly body: { readonly force?: IForce; readonly error?: string };
}> {
  const response = await createInProcessApiFetch()(`/api/forces/${forceId}`, {
    method: 'GET',
  });
  return {
    status: response.status,
    ok: response.ok,
    body: (await response.json()) as {
      readonly force?: IForce;
      readonly error?: string;
    },
  };
}

describe('ForceRepository.helpers.server registered server seam and assigned stats', () => {
  beforeEach(() => {
    initializeInProcessApiDatabase();
  });

  afterEach(() => {
    bvOverride = null;
    jest.restoreAllMocks();
    resetForceService();
    resetForceRepository();
    resetSQLiteService();
  });

  it('computes live BV with zero tonnage for campaign-assigned canonical and custom Infantry through the registered server API', async () => {
    const db = getSQLiteService().getDatabase();
    const repo = getForceRepository();
    const created = repo.createForce({
      name: 'Infantry Assigned Force',
      forceType: ForceType.Lance,
    });
    const force = repo.getForceById(created.id!)!;
    const [canonicalSlot, customSlot] = force.assignments;

    const canonicalInfRef = 'infantry:aa-jump-infantry-292nd-league-regulars';
    const canonicalInf = loadCatalogUnit(canonicalInfRef);
    expect(canonicalInf.tonnage).toBeUndefined();

    const parsedInf = UnitContract.parse(canonicalInf);
    if (!isDefinitionForFamily('infantry', parsedInf)) {
      throw new Error('Expected infantry fixture');
    }
    const infConfig = mapInfantryDefinition(parsedInf);
    const customInfId = 'custom-inf-assigned-1';
    const customInfRef = `infantry:${customInfId}`;
    const customInf = {
      ...serializeCustomSmallUnitState(
        { ...createDefaultInfantryState(infConfig), ...infConfig },
        {
          id: customInfId,
          chassis: 'Assigned Jump Infantry',
          variant: '292nd',
          era: Era.CLAN_INVASION,
        },
      ),
      id: customInfId,
    };
    expect(customInf.tonnage).toBeUndefined();

    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-inf',
      unitId: 'roster-inf-canonical',
      unitRef: canonicalInfRef,
      unitSource: 'canonical',
      data: JSON.stringify(canonicalInf),
    });
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-inf',
      unitId: 'roster-inf-custom',
      unitRef: customInfRef,
      unitSource: 'custom',
      sourceVersion: 1,
      data: JSON.stringify(customInf),
    });

    expect(
      resolveNodeCanonicalUnitStats(canonicalInfRef, {
        campaignId: 'camp-inf',
        rosterUnitId: 'roster-inf-canonical',
      }),
    ).toEqual({ bv: 98, tonnage: 0 });
    expect(
      resolveNodeCanonicalUnitStats(customInfRef, {
        campaignId: 'camp-inf',
        rosterUnitId: 'roster-inf-custom',
      }),
    ).toEqual({ bv: 98, tonnage: 0 });

    await assignSlotViaApi(canonicalSlot.id, {
      unitId: canonicalInfRef,
      campaignId: 'camp-inf',
      rosterUnitId: 'roster-inf-canonical',
    });
    await assignSlotViaApi(customSlot.id, {
      unitId: customInfRef,
      campaignId: 'camp-inf',
      rosterUnitId: 'roster-inf-custom',
    });

    const apiResult = await fetchForceViaApi(created.id!);
    expect(apiResult.status).toBe(200);
    expect(apiResult.body.force?.stats).toMatchObject({
      complete: true,
      missingUnits: [],
      totalBV: 196,
      totalTonnage: 0,
      assignedUnits: 2,
    });
  });

  it('resolves legacy bare and family-qualified BattleMech refs equivalently while keeping cross-family duplicate IDs isolated', async () => {
    const db = getSQLiteService().getDatabase();
    const repo = getForceRepository();
    const created = repo.createForce({
      name: 'Qualified and Legacy Force',
      forceType: ForceType.Lance,
    });
    const [slotA, slotB, slotC, slotD] = repo.getForceById(
      created.id!,
    )!.assignments;

    const atlas = loadCatalogUnit('atlas-as7-d');
    const modifiedAtlas = { ...atlas, tonnage: 95 };
    const modifiedAtlasBV = bvAdapter.calculateUnitBV(modifiedAtlas);
    const mechTomahawk = loadCatalogUnit('tomahawk-c');
    const aeroTomahawk = loadCatalogUnit('aerospace:tomahawk-c');
    const mechTomahawkBV = bvAdapter.calculateUnitBV(mechTomahawk);
    const aeroTomahawkBV = bvAdapter.calculateUnitBV(aeroTomahawk);
    expect(mechTomahawkBV).not.toBe(aeroTomahawkBV);

    // Recorded with legacy bare ref, queried with family-qualified BattleMech ref.
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-ref',
      unitId: 'roster-bare-recorded',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      data: JSON.stringify(modifiedAtlas),
    });
    // Recorded with family-qualified BattleMech ref, queried with legacy bare ref.
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-ref',
      unitId: 'roster-qualified-recorded',
      unitRef: 'battlemechs:atlas-as7-d',
      unitSource: 'canonical',
      data: JSON.stringify(modifiedAtlas),
    });
    // Cross-family payload mismatch: aerospace ref carrying BattleMech tomahawk-c data.
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-ref',
      unitId: 'roster-wrong-family-payload',
      unitRef: 'aerospace:tomahawk-c',
      unitSource: 'canonical',
      data: JSON.stringify(mechTomahawk),
    });
    // Cross-family ref mismatch: bare BattleMech tomahawk-c recorded, aerospace queried.
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-ref',
      unitId: 'roster-mech-tomahawk',
      unitRef: 'tomahawk-c',
      unitSource: 'canonical',
      data: JSON.stringify(mechTomahawk),
    });

    expect(
      resolveNodeCanonicalUnitStats('battlemechs:atlas-as7-d', {
        campaignId: 'camp-ref',
        rosterUnitId: 'roster-bare-recorded',
      }),
    ).toEqual({ bv: modifiedAtlasBV, tonnage: 95 });

    expect(
      resolveNodeCanonicalUnitStats('atlas-as7-d', {
        campaignId: 'camp-ref',
        rosterUnitId: 'roster-qualified-recorded',
      }),
    ).toEqual({ bv: modifiedAtlasBV, tonnage: 95 });

    expect(
      resolveNodeCanonicalUnitStats('aerospace:tomahawk-c', {
        campaignId: 'camp-ref',
        rosterUnitId: 'roster-mech-tomahawk',
      }),
    ).toEqual({
      missingUnit: { family: 'aerospace', id: 'tomahawk-c' },
    });

    expect(
      resolveNodeCanonicalUnitStats('aerospace:tomahawk-c', {
        campaignId: 'camp-ref',
        rosterUnitId: 'roster-wrong-family-payload',
      }),
    ).toEqual({
      missingUnit: { family: 'aerospace', id: 'tomahawk-c' },
    });

    // Verify registered API seam totals legacy + qualified + duplicate-ID families accurately.
    await assignSlotViaApi(slotA.id, {
      unitId: 'battlemechs:atlas-as7-d',
      campaignId: 'camp-ref',
      rosterUnitId: 'roster-bare-recorded',
    });
    await assignSlotViaApi(slotB.id, {
      unitId: 'atlas-as7-d',
      campaignId: 'camp-ref',
      rosterUnitId: 'roster-qualified-recorded',
    });
    await assignSlotViaApi(slotC.id, { unitId: 'tomahawk-c' });
    await assignSlotViaApi(slotD.id, { unitId: 'aerospace:tomahawk-c' });

    const apiResult = await fetchForceViaApi(created.id!);
    expect(apiResult.status).toBe(200);
    expect(apiResult.body.force?.stats).toMatchObject({
      complete: true,
      missingUnits: [],
      totalBV: modifiedAtlasBV * 2 + mechTomahawkBV + aeroTomahawkBV,
      totalTonnage: 95 * 2 + mechTomahawk.tonnage + aeroTomahawk.tonnage,
      assignedUnits: 4,
    });
  });

  it('distinguishes genuine BV calculation failures from missing or corrupt assigned data through the server API', async () => {
    const db = getSQLiteService().getDatabase();
    const repo = getForceRepository();

    const atlas = loadCatalogUnit('atlas-as7-d');
    const { armor: _missingMechArmor, ...brokenCanonicalAtlas } = atlas;
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-err',
      unitId: 'roster-broken-canonical',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      data: JSON.stringify(brokenCanonicalAtlas),
    });

    const tankState = mapToVehicleState(
      loadCatalogUnit('vehicles:ac-2-carrier'),
    );
    const validCustomTank = serializeCustomVehicleState(tankState, {
      id: 'custom-broken-assigned-tank',
      chassis: 'Broken Assigned Tank',
      variant: 'V1',
      era: Era.CLAN_INVASION,
    });
    const { movement: _missingTankMovement, ...brokenCustomTank } =
      validCustomTank;
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-err',
      unitId: 'roster-broken-custom',
      unitRef: 'vehicles:custom-broken-assigned-tank',
      unitSource: 'custom',
      sourceVersion: 1,
      data: JSON.stringify({
        ...brokenCustomTank,
        id: 'custom-broken-assigned-tank',
      }),
    });

    // Non-infantry design missing tonnage must fail BV/tonnage validation, not coerce to 0 or missingUnit.
    const { tonnage: _missingMechTonnage, ...tonnagelessAtlas } = atlas;
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-err',
      unitId: 'roster-no-tonnage-mech',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      data: JSON.stringify(tonnagelessAtlas),
    });

    // Explicit negative tonnage on Infantry must fail validation, not default to 0 or missingUnit.
    const canonicalInf = loadCatalogUnit(
      'infantry:aa-jump-infantry-292nd-league-regulars',
    );
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-err',
      unitId: 'roster-negative-tonnage-inf',
      unitRef: 'infantry:aa-jump-infantry-292nd-league-regulars',
      unitSource: 'canonical',
      data: JSON.stringify({ ...canonicalInf, tonnage: -2 }),
    });

    // Conflicting internal family vs unitType must fail closed.
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-err',
      unitId: 'roster-conflicting-family',
      unitRef: 'aerospace:custom-conflict-1',
      unitSource: 'custom',
      sourceVersion: 1,
      data: JSON.stringify({
        ...validCustomTank,
        id: 'custom-conflict-1',
        family: 'aerospace',
      }),
    });

    expect(() =>
      resolveNodeCanonicalUnitStats('atlas-as7-d', {
        campaignId: 'camp-err',
        rosterUnitId: 'roster-broken-canonical',
      }),
    ).toThrow(/armor/i);

    expect(() =>
      resolveNodeCanonicalUnitStats('vehicles:custom-broken-assigned-tank', {
        campaignId: 'camp-err',
        rosterUnitId: 'roster-broken-custom',
      }),
    ).toThrow(/movement/i);

    expect(() =>
      resolveNodeCanonicalUnitStats('atlas-as7-d', {
        campaignId: 'camp-err',
        rosterUnitId: 'roster-no-tonnage-mech',
      }),
    ).toThrow(/tonnage/i);

    expect(() =>
      resolveNodeCanonicalUnitStats(
        'infantry:aa-jump-infantry-292nd-league-regulars',
        {
          campaignId: 'camp-err',
          rosterUnitId: 'roster-negative-tonnage-inf',
        },
      ),
    ).toThrow(/tonnage/i);

    expect(() =>
      resolveNodeCanonicalUnitStats('aerospace:custom-conflict-1', {
        campaignId: 'camp-err',
        rosterUnitId: 'roster-conflicting-family',
      }),
    ).toThrow(/conflicts/i);

    // Through the real GET /api/forces/[id] seam, a BV calculation failure must return 500, not 200 incomplete.
    const brokenForce = repo.createForce({
      name: 'Broken Assigned Force',
      forceType: ForceType.Lance,
    });
    const brokenSlot = repo.getForceById(brokenForce.id!)!.assignments[0];
    await assignSlotViaApi(brokenSlot.id, {
      unitId: 'atlas-as7-d',
      campaignId: 'camp-err',
      rosterUnitId: 'roster-broken-canonical',
    });
    const brokenApiResult = await fetchForceViaApi(brokenForce.id!);
    expect(brokenApiResult.status).toBe(500);
    expect(brokenApiResult.body.error).toMatch(/armor/i);

    // Genuine missing/corrupt stored record still marks the force incomplete (200 with missingUnits).
    const corruptForce = repo.createForce({
      name: 'Corrupt Assigned Force',
      forceType: ForceType.Lance,
    });
    const corruptSlot = repo.getForceById(corruptForce.id!)!.assignments[0];
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-corrupt',
      unitId: 'roster-deleted-copy',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      data: JSON.stringify(atlas),
    });
    db.prepare(
      'DELETE FROM campaign_unit_construction WHERE campaign_id = ?',
    ).run('camp-corrupt');
    await assignSlotViaApi(corruptSlot.id, {
      unitId: 'atlas-as7-d',
      campaignId: 'camp-corrupt',
      rosterUnitId: 'roster-deleted-copy',
    });
    const corruptApiResult = await fetchForceViaApi(corruptForce.id!);
    expect(corruptApiResult.status).toBe(200);
    expect(corruptApiResult.body.force?.stats).toMatchObject({
      complete: false,
      missingUnits: [{ family: 'battlemechs', id: 'atlas-as7-d' }],
      totalBV: 0,
      totalTonnage: 0,
    });
  });

  it('preserves legitimate zero BV (normalizing -0) and rejects non-finite or negative BV across catalog and assigned paths', () => {
    const db = getSQLiteService().getDatabase();
    const atlas = loadCatalogUnit('atlas-as7-d');
    const customAtlas = { ...atlas, id: 'custom-zero-bv' };

    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-zero',
      unitId: 'roster-zero-canonical',
      unitRef: 'atlas-as7-d',
      unitSource: 'canonical',
      data: JSON.stringify(atlas),
    });
    writeCampaignUnitConstruction(db, {
      campaignId: 'camp-zero',
      unitId: 'roster-zero-custom',
      unitRef: 'custom-zero-bv',
      unitSource: 'custom',
      sourceVersion: 1,
      data: JSON.stringify(customAtlas),
    });

    const paths = [
      {
        label: 'catalog canonical',
        call: () => resolveNodeCanonicalUnitStats('atlas-as7-d'),
      },
      {
        label: 'assigned canonical',
        call: () =>
          resolveNodeCanonicalUnitStats('atlas-as7-d', {
            campaignId: 'camp-zero',
            rosterUnitId: 'roster-zero-canonical',
          }),
      },
      {
        label: 'assigned custom',
        call: () =>
          resolveNodeCanonicalUnitStats('custom-zero-bv', {
            campaignId: 'camp-zero',
            rosterUnitId: 'roster-zero-custom',
          }),
      },
    ];

    for (const target of paths) {
      bvOverride = () => 0;
      const zeroStats = target.call();
      expect(zeroStats).toEqual({ bv: 0, tonnage: 100 });
      expect(Object.is((zeroStats as { bv: number }).bv, 0)).toBe(true);

      bvOverride = () => -0;
      const negZeroStats = target.call();
      expect(negZeroStats).toEqual({ bv: 0, tonnage: 100 });
      expect(Object.is((negZeroStats as { bv: number }).bv, 0)).toBe(true);

      for (const badBV of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
        bvOverride = () => badBV;
        expect(() => target.call()).toThrow(/Unavailable BV/i);
      }
    }
  });
});
