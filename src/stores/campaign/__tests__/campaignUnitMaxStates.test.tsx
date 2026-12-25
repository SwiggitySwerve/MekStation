/**
 * Construction-maxima population for campaign roster units.
 *
 * Red-first coverage for roadmap node `R9.roster-damage` slice S2:
 * `campaign.unitMaxStates[unitId]` is populated through the established
 * canonical/custom source authority — `CanonicalUnitService` for canonical
 * refs, the custom-unit source for `custom-*` refs — at the point a unit
 * joins the roster and, for existing campaigns, on campaign load when the
 * entry is missing. A missing or deleted design leaves the entry absent;
 * nothing is ever substituted.
 */

import type { IFullUnit } from '@/services/units/CanonicalUnitService';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { sparesOf } from '@/lib/campaign/maxState/knownSpares';
import { buildPopulatedCampaign } from '@/lib/campaign/persistence/__tests__/campaignFixture';
import { buildSerializedCampaign } from '@/lib/campaign/persistence/campaignEnvelope';
import { crewSeats } from '@/lib/campaign/personnel/vehicleCrew';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import atlas from '../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import ares from '../../../../public/data/units/battlemechs/6-dark-age/experimental/Ares ARS-V1 Zeus.json';
import scorpion from '../../../../public/data/units/vehicles/Scorpion Light Tank.json';

jest.mock('@/services/units/CanonicalUnitService', () => {
  const unitStore: Record<string, unknown> = {};
  return {
    getCanonicalUnitService: () => ({
      getById: jest.fn(async (id: string) => unitStore[id] ?? null),
      getIndex: jest.fn(async () => []),
    }),
    __setUnit: (id: string, data: unknown) => {
      unitStore[id] = data;
    },
    __clearUnits: () => {
      for (const key of Object.keys(unitStore)) delete unitStore[key];
    },
  };
});

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn(), getVersion: jest.fn() },
}));

jest.mock('@/lib/campaign/fetchAssignedDesign', () => ({
  fetchAssignedDesign: jest.fn(),
}));

let mockCampaignStore: ReturnType<
  typeof import('../useCampaignStore').createCampaignStore
>;

jest.mock('../useCampaignStore', () => {
  const actual = jest.requireActual('../useCampaignStore');
  return { ...actual, useCampaignStore: () => mockCampaignStore };
});

const canonicalMock = jest.requireMock(
  '@/services/units/CanonicalUnitService',
) as {
  __setUnit: (id: string, data: unknown) => void;
  __clearUnits: () => void;
};

/** The accessor signature `registerCampaignStoreAccessor` expects. */
type MockAccessor = Parameters<typeof registerCampaignStoreAccessor>[0];

import { computeDamagePercent } from '@/components/campaign/RosterStateCards';

import {
  installCampaignPersistenceWiring,
  uninstallCampaignPersistenceWiring,
} from '../campaignPersistenceWiring';
import {
  assignCampaignPilot,
  unassignCampaignPilot,
} from '../campaignPilotAssignment';
import { registerCampaignStoreAccessor } from '../campaignStoreAccessor';
import {
  ensureCampaignUnitMaxStates,
  prepareCampaignUnitMaxStates,
  readMechCrews,
} from '../campaignUnitMaxStates';
import {
  AUTO_SAVE_DEBOUNCE_MS,
  useCampaignPersistenceStore,
} from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { createCampaignStore } from '../useCampaignStore';

const CANONICAL_REF = 'test-medium-tmd-1a';
const CUSTOM_REF = 'custom-workbench-atlas';

/**
 * 50-ton canonical fixture: 9 + 20 front + 6 rear + 12 = 47 armor points,
 * and the standard 50-ton structure row (head 3, CT 16, side torso 12,
 * arm 8, leg 12).
 */
function canonicalUnit(): IFullUnit {
  return {
    id: CANONICAL_REF,
    chassis: 'Testmech',
    variant: 'TMD-1A',
    tonnage: 50,
    techBase: 'INNER_SPHERE',
    era: 'SUCCESSION_WARS',
    unitType: 'BattleMech',
    engine: { type: 'FUSION', rating: 250 },
    armor: {
      type: 'STANDARD',
      allocation: {
        HEAD: 9,
        CENTER_TORSO: { front: 20, rear: 6 },
        LEFT_ARM: 12,
      },
    },
    structure: { type: 'STANDARD' },
    heatSinks: { type: 'SINGLE', count: 10 },
    movement: { walk: 5, jump: 0 },
    equipment: [{ id: 'medium-laser', location: 'CENTER_TORSO' }],
  } as unknown as IFullUnit;
}

/** Saved custom design: the real Atlas with a distinctive left-arm value. */
const savedCustom = {
  ...atlas,
  id: CUSTOM_REF,
  variant: 'Workbench',
  armor: {
    ...atlas.armor,
    allocation: { ...atlas.armor.allocation, LEFT_ARM: 30 },
  },
};

function projection(
  overrides: Partial<IRosterUnitProjection> = {},
): IRosterUnitProjection {
  return {
    unitId: 'unit-1',
    unitName: 'Testmech TMD-1A',
    chassisVariant: 'TMD-1A',
    readiness: 'Ready',
    unitRef: CANONICAL_REF,
    unitSource: 'canonical',
    ...overrides,
  };
}

function combatState(
  unitId: string,
  overrides: Partial<IUnitCombatState> = {},
): IUnitCombatState {
  return {
    unitId,
    currentArmorPerLocation: {},
    currentStructurePerLocation: {},
    destroyedLocations: [],
    destroyedComponents: [],
    heatEnd: 0,
    ammoRemaining: {},
    combatReady: true,
    lastCombatOutcomeId: null,
    lastUpdated: null,
    ...overrides,
  };
}

describe('campaign unit max-state population', () => {
  let store: ReturnType<typeof createCampaignStore>;

  beforeEach(() => {
    canonicalMock.__clearUnits();
    canonicalMock.__setUnit(CANONICAL_REF, canonicalUnit());
    jest.mocked(customUnitApiService.getById).mockReset();
    jest.mocked(customUnitApiService.getVersion).mockReset();
    jest.mocked(fetchAssignedDesign).mockReset();
    jest.mocked(fetchAssignedDesign).mockResolvedValue({ kind: 'unbound' });
    store = createCampaignStore();
    mockCampaignStore = store;
    registerCampaignStoreAccessor(
      () => store as unknown as ReturnType<MockAccessor>,
    );
    useCampaignRosterStore.getState().reset();
    useCampaignPersistenceStore.getState().reset();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  function seedCampaign(): ICampaign {
    store.getState().createCampaign('Red Devils', CampaignType.MERCENARY);
    const campaign = store.getState().campaign;
    if (!campaign) throw new Error('campaign not created');
    return campaign;
  }

  it('resolves canonical roster maxima through the canonical unit service', async () => {
    seedCampaign();
    useCampaignRosterStore.getState().addUnit(projection());

    await ensureCampaignUnitMaxStates();

    const maxState = store.getState().campaign?.unitMaxStates?.['unit-1'];
    expect(maxState).toBeDefined();
    expect(maxState?.maxArmorPerLocation).toEqual({
      head: 9,
      center_torso: 20,
      center_torso_rear: 6,
      left_arm: 12,
    });
    expect(maxState?.maxStructurePerLocation).toEqual({
      head: 3,
      center_torso: 16,
      left_torso: 12,
      right_torso: 12,
      left_arm: 8,
      right_arm: 8,
      left_leg: 12,
      right_leg: 12,
    });
  });

  it.each(['unsaved', 'stored'] as const)(
    'fills the new price of a unit an older %s save has limits for',
    async (kind) => {
      canonicalMock.__setUnit(atlas.id, atlas);
      if (kind === 'stored')
        jest.mocked(fetchAssignedDesign).mockResolvedValue({
          kind: 'bound',
          unitSource: 'canonical',
          design: atlas as unknown as IFullUnit,
          digest: 'digest-1',
        });
      const unit = projection({ unitRef: atlas.id });
      const persisted = kind === 'stored' ? 'campaign-1' : undefined;
      const fresh = await prepareCampaignUnitMaxStates(
        [unit],
        undefined,
        persisted,
      );
      const { newPrice, ...older } = fresh!['unit-1'];
      expect(newPrice?.cBills).toBeGreaterThan(1_000_000);

      const loaded = await prepareCampaignUnitMaxStates(
        [unit],
        { 'unit-1': older },
        persisted,
      );

      // The names of the spares are known, but not written into an older save.
      const { spares, ...price } = newPrice!;
      expect(loaded!['unit-1']).toEqual({ ...older, newPrice: price });
      expect(sparesOf(loaded!['unit-1'])).toEqual(spares);
      // Nothing left to fill, so a second load writes nothing.
      expect(
        await prepareCampaignUnitMaxStates([unit], loaded, persisted),
      ).toBe(loaded);
    },
  );

  it('resolves custom roster maxima through the custom unit source', async () => {
    jest
      .mocked(customUnitApiService.getById)
      .mockResolvedValue(savedCustom as never);
    seedCampaign();
    useCampaignRosterStore.getState().addUnit(
      projection({
        unitId: 'unit-custom',
        unitRef: CUSTOM_REF,
        unitSource: 'custom',
      }),
    );

    await ensureCampaignUnitMaxStates();

    const maxState = store.getState().campaign?.unitMaxStates?.['unit-custom'];
    expect(customUnitApiService.getById).toHaveBeenCalledWith(CUSTOM_REF);
    expect(maxState?.maxArmorPerLocation.left_arm).toBe(30);
    expect(maxState?.maxStructurePerLocation.center_torso).toBe(31);
  });

  it('uses the assigned revision for repair limits and refuses an unavailable revision', async () => {
    jest
      .mocked(customUnitApiService.getById)
      .mockResolvedValue({ ...atlas, id: CUSTOM_REF } as never);
    jest
      .mocked(customUnitApiService.getVersion)
      .mockImplementation(async (_, version) =>
        version === 2
          ? null
          : {
              version: 1,
              savedAt: '3025-01-01',
              notes: null,
              revertSource: null,
              data: savedCustom as unknown as IFullUnit,
            },
      );
    seedCampaign();
    for (const sourceVersion of [1, 2, 3]) {
      useCampaignRosterStore.getState().addUnit(
        projection({
          unitId: `copy-${sourceVersion}`,
          unitRef: CUSTOM_REF,
          unitSource: 'custom',
          sourceVersion,
        }),
      );
    }
    await ensureCampaignUnitMaxStates();
    const limits = store.getState().campaign?.unitMaxStates;
    expect(limits?.['copy-1']?.maxArmorPerLocation.left_arm).toBe(30);
    expect(limits?.['copy-2']).toBeUndefined();
    expect(limits?.['copy-3']).toBeUndefined();
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it('rechecks old custom repair limits once against the assigned revision, leaving damage untouched', async () => {
    seedCampaign();
    const unit = projection({
      unitSource: 'custom',
      unitRef: CUSTOM_REF,
      sourceVersion: 1,
    });
    useCampaignRosterStore.getState().addUnit(unit);
    const damage = combatState(unit.unitId, {
      currentArmorPerLocation: { left_arm: 9 },
    });
    store.getState().updateCampaign({
      unitCombatStates: { [unit.unitId]: damage },
      unitMaxStates: {
        [unit.unitId]: {
          unitId: unit.unitId,
          maxArmorPerLocation: { left_arm: 34 },
          maxStructurePerLocation: {},
          maxAmmoPerBin: {},
        },
      },
    });
    jest.mocked(customUnitApiService.getVersion).mockResolvedValue({
      version: 1,
      savedAt: '3025-01-01',
      notes: null,
      revertSource: null,
      data: savedCustom as unknown as IFullUnit,
    });
    await ensureCampaignUnitMaxStates();
    const saved = store.getState().campaign!;
    const verified = saved.unitMaxStates?.[unit.unitId];
    expect(verified?.maxArmorPerLocation.left_arm).toBe(30);
    expect(saved.unitCombatStates[unit.unitId]).toEqual(damage);
    const persisted = buildSerializedCampaign(saved, 'device', 1).body
      .unitMaxStates;
    expect(await prepareCampaignUnitMaxStates([unit], persisted)).toBe(
      persisted,
    );
    expect(customUnitApiService.getVersion).toHaveBeenCalledTimes(1);
    expect(customUnitApiService.getById).not.toHaveBeenCalled();

    jest.mocked(customUnitApiService.getVersion).mockResolvedValue(null);
    for (const changed of [
      { ...unit, sourceVersion: 2 },
      { ...unit, unitRef: 'custom-other' },
    ]) {
      const next = await prepareCampaignUnitMaxStates([changed], persisted);
      expect(next?.[unit.unitId]).toBeUndefined();
    }
    expect(persisted?.[unit.unitId]).toEqual(verified);
  });

  it('does not trust old repair limits just because the campaign cache key still matches', async () => {
    const campaign = seedCampaign();
    const unit = projection({
      unitSource: 'custom',
      unitRef: CUSTOM_REF,
      sourceVersion: 3,
    });
    useCampaignRosterStore.getState().initRoster(campaign.id);
    useCampaignRosterStore.getState().addUnit(unit);
    const stale = {
      ...campaign,
      unitMaxStates: {
        [unit.unitId]: {
          unitId: unit.unitId,
          maxArmorPerLocation: { left_arm: 34 },
          maxStructurePerLocation: {},
          maxAmmoPerBin: {},
        },
      },
    };
    const saved = buildSerializedCampaign(stale, 'device', 2, {
      campaignId: campaign.id,
      units: [unit],
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });
    store.setState({
      campaign: stale,
      cachedCampaignKey: { instanceId: saved.instanceId, revision: 2 },
    });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => saved,
    } as Response);
    jest.mocked(customUnitApiService.getVersion).mockResolvedValue(null);
    expect(
      await useCampaignPersistenceStore.getState().loadCampaign(campaign.id),
    ).toBe(true);
    expect(
      store.getState().campaign?.unitMaxStates?.[unit.unitId],
    ).toBeUndefined();
    expect(customUnitApiService.getVersion).toHaveBeenCalledWith(CUSTOM_REF, 3);
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it('leaves the entry absent when the recorded revision is unavailable', async () => {
    seedCampaign();
    const unit = projection({
      unitSource: 'custom',
      unitRef: CUSTOM_REF,
      sourceVersion: 7,
    });
    useCampaignRosterStore.getState().addUnit(unit);
    jest.mocked(customUnitApiService.getVersion).mockResolvedValue(null);
    await ensureCampaignUnitMaxStates();
    expect(customUnitApiService.getVersion).toHaveBeenCalledWith(CUSTOM_REF, 7);
    expect(
      store.getState().campaign?.unitMaxStates?.['unit-1'],
    ).toBeUndefined();
  });

  it.each(['capital', 'battlearmor', 'infantry', 'protomechs'])(
    'never assigns BattleMech repair limits to %s',
    async (family) => {
      seedCampaign();
      const unitRef = `${family}:example`;
      canonicalMock.__setUnit(unitRef, {
        id: 'example',
        family,
        unitType: family,
      });
      useCampaignRosterStore.getState().addUnit(projection({ unitRef }));
      await ensureCampaignUnitMaxStates();
      expect(
        store.getState().campaign?.unitMaxStates?.['unit-1'],
      ).toBeUndefined();
    },
  );

  it('leaves the entry absent when the custom design is deleted', async () => {
    jest.mocked(customUnitApiService.getById).mockResolvedValue(null as never);
    seedCampaign();
    useCampaignRosterStore.getState().addUnit(projection());
    useCampaignRosterStore.getState().addUnit(
      projection({
        unitId: 'unit-deleted',
        unitRef: CUSTOM_REF,
        unitSource: 'custom',
      }),
    );

    await ensureCampaignUnitMaxStates();

    const maxStates = store.getState().campaign?.unitMaxStates ?? {};
    expect(maxStates['unit-deleted']).toBeUndefined();
    // One unresolvable design does not poison the rest of the batch.
    expect(maxStates['unit-1']).toBeDefined();
  });

  it('leaves the entry absent when the ref contradicts the recorded source', async () => {
    jest
      .mocked(customUnitApiService.getById)
      .mockResolvedValue(savedCustom as never);
    seedCampaign();
    // A canonical-source roster unit carrying a custom-* ref: resolving it
    // by prefix alone would hand it the other authority's maxima.
    useCampaignRosterStore.getState().addUnit(
      projection({
        unitId: 'unit-mismatch',
        unitRef: CUSTOM_REF,
        unitSource: 'canonical',
      }),
    );

    await ensureCampaignUnitMaxStates();

    expect(
      store.getState().campaign?.unitMaxStates?.['unit-mismatch'],
    ).toBeUndefined();
    expect(customUnitApiService.getById).not.toHaveBeenCalled();
  });

  it('backfills a missing entry when an existing campaign is loaded', async () => {
    const persisted = buildPopulatedCampaign();
    const envelope = buildSerializedCampaign(persisted, 'device-y', 3, {
      campaignId: persisted.id,
      units: [projection()],
      pilots: [],
      missions: [],
      activeMissionId: null,
      missionCount: 0,
    });
    jest.spyOn(global, 'fetch').mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => envelope,
    } as Response);

    const ok = await useCampaignPersistenceStore
      .getState()
      .loadCampaign(persisted.id);

    expect(ok).toBe(true);
    expect(store.getState().campaign?.unitMaxStates?.['unit-1']).toBeDefined();
  });

  it('yields a real damage percentage once maxima are populated', async () => {
    seedCampaign();
    useCampaignRosterStore.getState().addUnit(projection());
    await ensureCampaignUnitMaxStates();

    const maxState = store.getState().campaign?.unitMaxStates?.['unit-1'];
    if (!maxState) throw new Error('maxima were not populated');
    // All armor gone and every location whole: damaged, but not destroyed.
    const total = (points: Readonly<Record<string, number>>) =>
      Object.values(points).reduce((sum, value) => sum + value, 0);
    const armor = total(maxState.maxArmorPerLocation);
    const structure = total(maxState.maxStructurePerLocation);

    await store.getState().updateCampaign({
      unitCombatStates: {
        'unit-1': combatState('unit-1', {
          currentArmorPerLocation: Object.fromEntries(
            Object.keys(maxState.maxArmorPerLocation).map((key) => [key, 0]),
          ),
          currentStructurePerLocation: maxState.maxStructurePerLocation,
        }),
      },
    });

    const state = store.getState().campaign!.unitCombatStates['unit-1'];
    expect(computeDamagePercent(state, maxState)).toBe(
      Math.round((100 * armor) / (armor + structure)),
    );
  });

  describe('a persisted roster reads its assigned copies (task 1.2.2)', () => {
    const CANONICAL_DIGEST = 'a'.repeat(64);
    const CUSTOM_DIGEST = 'b'.repeat(64);
    const canonicalRow = projection();
    const customRow = projection({
      unitId: 'unit-custom',
      unitRef: CUSTOM_REF,
      unitSource: 'custom',
      sourceVersion: 1,
    });

    function limits(
      unitId: string,
      leftArm: number,
      extra: object = {},
    ): IUnitMaxState {
      return {
        unitId,
        ...extra,
        maxArmorPerLocation: { left_arm: leftArm },
        maxStructurePerLocation: {},
        maxAmmoPerBin: {},
      };
    }

    function answerWithAssignedCopies(): void {
      jest.mocked(fetchAssignedDesign).mockImplementation(async (_, unit) =>
        unit.unitSource === 'custom'
          ? {
              kind: 'bound',
              unitSource: 'custom',
              design: savedCustom as Record<string, unknown>,
              digest: CUSTOM_DIGEST,
            }
          : {
              kind: 'bound',
              unitSource: 'canonical',
              design: canonicalUnit(),
              digest: CANONICAL_DIGEST,
            },
      );
    }

    /** What the library and catalog would answer if anything asked them. */
    function latestSourcesDisagree(): void {
      canonicalMock.__setUnit(CANONICAL_REF, {
        ...canonicalUnit(),
        armor: {
          type: 'STANDARD',
          allocation: {
            HEAD: 3,
            CENTER_TORSO: { front: 4, rear: 1 },
            LEFT_ARM: 2,
          },
        },
      });
      jest
        .mocked(customUnitApiService.getById)
        .mockResolvedValue({ ...atlas, id: CUSTOM_REF } as never);
      jest.mocked(customUnitApiService.getVersion).mockResolvedValue({
        version: 1,
        savedAt: '3025-01-01',
        notes: null,
        revertSource: null,
        data: { ...atlas, id: CUSTOM_REF } as unknown as IFullUnit,
      });
    }

    function expectNoLibraryOrCatalogRead(): void {
      expect(customUnitApiService.getById).not.toHaveBeenCalled();
      expect(customUnitApiService.getVersion).not.toHaveBeenCalled();
    }

    it('takes limits from the copy after the library design is deleted and the built-in is edited', async () => {
      answerWithAssignedCopies();
      latestSourcesDisagree();
      jest.mocked(customUnitApiService.getVersion).mockResolvedValue(null);
      jest
        .mocked(customUnitApiService.getById)
        .mockResolvedValue(null as never);

      const next = await prepareCampaignUnitMaxStates(
        [canonicalRow, customRow],
        undefined,
        'camp-1',
      );

      expect(next?.['unit-1']?.maxArmorPerLocation).toEqual({
        head: 9,
        center_torso: 20,
        center_torso_rear: 6,
        left_arm: 12,
      });
      expect(next?.['unit-1']?.assignedCopy).toEqual({
        unitRef: CANONICAL_REF,
        unitSource: 'canonical',
        digest: CANONICAL_DIGEST,
      });
      expect(next?.['unit-custom']?.maxArmorPerLocation.left_arm).toBe(30);
      expect(next?.['unit-custom']?.assignedCopy).toEqual({
        unitRef: CUSTOM_REF,
        unitSource: 'custom',
        sourceVersion: 1,
        digest: CUSTOM_DIGEST,
      });
      expect(next?.['unit-custom']?.designRevision).toBeUndefined();
      expect(fetchAssignedDesign).toHaveBeenCalledWith('camp-1', canonicalRow);
      expect(fetchAssignedDesign).toHaveBeenCalledWith('camp-1', customRow);
      expectNoLibraryOrCatalogRead();
    });

    it('rechecks both sources, keeps damage and avoids rewriting verified values', async () => {
      const campaign = seedCampaign();
      useCampaignRosterStore.getState().addUnit(canonicalRow);
      useCampaignRosterStore.getState().addUnit(customRow);
      canonicalMock.__clearUnits();
      const damage = {
        'unit-1': combatState('unit-1', {
          currentArmorPerLocation: { left_arm: 3 },
        }),
        'unit-custom': combatState('unit-custom', {
          currentArmorPerLocation: { left_arm: 7 },
        }),
      };
      store.getState().updateCampaign({
        unitCombatStates: damage,
        unitMaxStates: {
          'unit-1': limits('unit-1', 99),
          // A pre-feature exact-version value still names no assigned copy.
          'unit-custom': limits('unit-custom', 34, {
            designRevision: { unitRef: CUSTOM_REF, version: 1 },
          }),
        },
      });
      answerWithAssignedCopies();

      await ensureCampaignUnitMaxStates(campaign.id);

      const after = store.getState().campaign!;
      expect(
        after.unitMaxStates?.['unit-1']?.maxArmorPerLocation.left_arm,
      ).toBe(12);
      expect(
        after.unitMaxStates?.['unit-custom']?.maxArmorPerLocation.left_arm,
      ).toBe(30);
      expect(after.unitCombatStates).toEqual(damage);
      expect(fetchAssignedDesign).toHaveBeenCalledTimes(2);

      await ensureCampaignUnitMaxStates(campaign.id);
      expect(store.getState().campaign).toBe(after);
      const persisted = buildSerializedCampaign(after, 'device', 1).body
        .unitMaxStates;
      expect(
        await prepareCampaignUnitMaxStates(
          [canonicalRow, customRow],
          persisted,
          campaign.id,
        ),
      ).toBe(persisted);
      expect(fetchAssignedDesign).toHaveBeenCalledTimes(6);
      expectNoLibraryOrCatalogRead();
    });

    it('confirms wizard limits against the copy on load without writing', async () => {
      const campaign = seedCampaign();
      useCampaignRosterStore.getState().addUnit(customRow);
      jest.mocked(customUnitApiService.getVersion).mockResolvedValue({
        version: 1,
        savedAt: '3025-01-01',
        notes: null,
        revertSource: null,
        data: savedCustom as unknown as IFullUnit,
      });
      await ensureCampaignUnitMaxStates();
      const wizard = store.getState().campaign;
      expect(wizard?.unitMaxStates?.['unit-custom']).toBeDefined();
      answerWithAssignedCopies();

      await ensureCampaignUnitMaxStates(campaign.id);

      expect(store.getState().campaign).toBe(wizard);
      expect(fetchAssignedDesign).toHaveBeenCalledTimes(1);
    });

    it.each(['replaces the browser copy', 'keeps the browser copy'])(
      'saves an edit made while a load that %s still reads unit limits',
      async (load) => {
        jest.useFakeTimers();
        const campaign = seedCampaign();
        useCampaignRosterStore.getState().addUnit(canonicalRow);
        const row = buildSerializedCampaign(campaign, 'device', 3, {
          campaignId: campaign.id,
          units: [canonicalRow],
          pilots: [],
          missions: [],
          activeMissionId: null,
          missionCount: 0,
        });
        if (load === 'keeps the browser copy')
          store.setState({
            cachedCampaignKey: { instanceId: row.instanceId, revision: 3 },
          });
        const fetchMock = jest.spyOn(global, 'fetch').mockImplementation(
          async (_, init) =>
            ({
              ok: true,
              status: 200,
              json: async () =>
                init?.method === 'PUT'
                  ? {
                      ...(JSON.parse(String(init.body)) as { envelope: object })
                        .envelope,
                      version: 4,
                    }
                  : row,
            }) as Response,
        );
        let answer: (design: { kind: 'unbound' }) => void = () => {};
        jest.mocked(fetchAssignedDesign).mockReturnValue(
          new Promise((resolve) => {
            answer = resolve;
          }),
        );
        installCampaignPersistenceWiring();
        try {
          const loading = useCampaignPersistenceStore
            .getState()
            .loadCampaign(campaign.id);
          await jest.advanceTimersByTimeAsync(0);
          expect(fetchAssignedDesign).toHaveBeenCalled();
          // The campaign is on screen now, so the player can already act.
          store.getState().updateCampaign({ name: 'Renamed Devils' });
          answer({ kind: 'unbound' });
          expect(await loading).toBe(true);
          expect(useCampaignPersistenceStore.getState().dirty).toBe(true);

          await jest.advanceTimersByTimeAsync(AUTO_SAVE_DEBOUNCE_MS);

          const writes = fetchMock.mock.calls
            .filter(([, init]) => init?.method === 'PUT')
            .map(([, init]) => JSON.parse(String(init?.body)));
          expect(writes).toEqual([
            expect.objectContaining({
              baseVersion: 3,
              envelope: expect.objectContaining({
                body: expect.objectContaining({ name: 'Renamed Devils' }),
              }),
            }),
          ]);
          expect(useCampaignPersistenceStore.getState().dirty).toBe(false);
        } finally {
          uninstallCampaignPersistenceWiring();
          jest.useRealTimers();
        }
      },
    );

    it('replaces unstamped limits that differ from the copy in any table', async () => {
      answerWithAssignedCopies();
      const fresh = (await prepareCampaignUnitMaxStates(
        [customRow],
        undefined,
        'camp-1',
      ))!['unit-custom'];
      const { assignedCopy, ...unstamped } = fresh;
      expect(assignedCopy?.digest).toBe(CUSTOM_DIGEST);
      const tables = [
        'maxArmorPerLocation',
        'maxStructurePerLocation',
        'maxAmmoPerBin',
      ] as const;
      for (const table of tables) {
        const [first] = Object.keys(unstamped[table]);
        for (const values of [
          { ...unstamped[table], [first]: unstamped[table][first] + 1 },
          { ...unstamped[table], extra: 1 },
        ]) {
          const next = await prepareCampaignUnitMaxStates(
            [customRow],
            { 'unit-custom': { ...unstamped, [table]: values } },
            'camp-1',
          );
          expect(next?.['unit-custom']).toEqual(fresh);
        }
      }
      const same = { 'unit-custom': unstamped };
      expect(
        await prepareCampaignUnitMaxStates([customRow], same, 'camp-1'),
      ).toBe(same);
    });

    it('does not trust edited repair numbers beside a copied digest', async () => {
      answerWithAssignedCopies();
      const fresh = (await prepareCampaignUnitMaxStates(
        [customRow],
        undefined,
        'camp-1',
      ))!['unit-custom'];
      const changed = {
        ...fresh,
        maxArmorPerLocation: { ...fresh.maxArmorPerLocation, left_arm: 999 },
      };
      const check = () =>
        prepareCampaignUnitMaxStates(
          [customRow],
          { 'unit-custom': changed },
          'camp-1',
        );
      expect((await check())?.['unit-custom']).toEqual(fresh);
      jest
        .mocked(fetchAssignedDesign)
        .mockResolvedValue({ kind: 'refused', message: 'copy missing' });
      expect((await check())?.['unit-custom']).toBeUndefined();
    });

    it('rechecks limits stamped with a different copy identity', async () => {
      answerWithAssignedCopies();
      const existing = {
        'unit-custom': limits('unit-custom', 34, {
          assignedCopy: {
            unitRef: CUSTOM_REF,
            unitSource: 'custom',
            sourceVersion: 2,
            digest: CUSTOM_DIGEST,
          },
        }),
      };
      const next = await prepareCampaignUnitMaxStates(
        [customRow],
        existing,
        'camp-1',
      );
      expect(next?.['unit-custom']?.maxArmorPerLocation.left_arm).toBe(30);
      expect(fetchAssignedDesign).toHaveBeenCalledTimes(1);
    });

    it.each([
      [
        'the server refuses',
        async () => ({ kind: 'refused', message: 'no' }) as const,
        undefined,
      ],
      [
        'the lookup fails in transport',
        undefined,
        () => Promise.reject(new Error('offline')),
      ],
      [
        'the copy has a bad digest',
        undefined,
        async () =>
          ({
            status: 200,
            json: async () => ({
              kind: 'bound',
              unitSource: 'canonical',
              design: canonicalUnit(),
              digest: 'not-a-digest',
            }),
          }) as Response,
      ],
    ])(
      'never substitutes the latest design when %s',
      async (_, answer, transport) => {
        latestSourcesDisagree();
        if (answer) {
          jest.mocked(fetchAssignedDesign).mockImplementation(answer);
        } else {
          const actual = jest.requireActual(
            '@/lib/campaign/fetchAssignedDesign',
          ) as { fetchAssignedDesign: typeof fetchAssignedDesign };
          jest
            .mocked(fetchAssignedDesign)
            .mockImplementation(actual.fetchAssignedDesign);
          jest.spyOn(global, 'fetch').mockImplementation(transport!);
        }
        const existing = {
          'unit-1': limits('unit-1', 99),
          'unit-custom': limits('unit-custom', 34, {
            designRevision: { unitRef: CUSTOM_REF, version: 1 },
          }),
        };

        const next = await prepareCampaignUnitMaxStates(
          [canonicalRow, customRow],
          existing,
          'camp-1',
        );

        expect(next?.['unit-1']).toBeUndefined();
        expect(next?.['unit-custom']).toBeUndefined();
        expect(existing['unit-1'].maxArmorPerLocation.left_arm).toBe(99);
        expect(fetchAssignedDesign).toHaveBeenCalledTimes(2);
        expectNoLibraryOrCatalogRead();
      },
    );

    it('gives the tank crew of an older save its trade, so it can leave and come back', async () => {
      const persisted = buildPopulatedCampaign();
      const tank = projection({
        unitId: 'tank',
        unitName: 'Scorpion Light Tank',
        unitRef: 'vehicles:scorpion-light-tank',
        pilotId: 'ann',
      });
      const pilot = {
        pilotId: 'ann',
        pilotName: 'Ann',
        status: CampaignPilotStatus.Active,
        wounds: 0,
        recoveryTime: 0,
        xp: 0,
        campaignXpEarned: 0,
        campaignKills: 0,
        campaignMissions: 0,
        hireDate: '3025-01-01T00:00:00.000Z',
        primaryRole: CampaignPersonnelRole.PILOT,
        rankIndex: 0,
      };
      const envelope = buildSerializedCampaign(persisted, 'device-y', 3, {
        campaignId: persisted.id,
        units: [tank],
        pilots: [
          { ...pilot, assignedUnitId: 'tank' },
          { ...pilot, pilotId: 'bo', pilotName: 'Bo' },
        ],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      });
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => envelope,
      } as Response);
      jest.mocked(fetchAssignedDesign).mockResolvedValue({
        kind: 'bound',
        unitSource: 'canonical',
        design: scorpion as never,
        digest: CANONICAL_DIGEST,
      });
      const save = useCampaignPersistenceStore.getState;
      const roles = () =>
        useCampaignRosterStore.getState().pilots.map((p) => p.primaryRole);

      expect(await save().loadCampaign(persisted.id)).toBe(true);
      expect(roles()).toEqual(['Vehicle Driver', 'Pilot']);
      // The change is owed to the server like any other edit.
      expect(save().dirty).toBe(true);

      expect(unassignCampaignPilot('ann')).toEqual({ applied: true });
      expect(assignCampaignPilot('tank', 'bo').applied).toBe(false);
      expect(assignCampaignPilot('tank', 'ann')).toEqual({ applied: true });
      expect(useCampaignRosterStore.getState().units[0].pilotId).toBe('ann');
    });

    it("reads an older save's seats for a page and changes nothing", async () => {
      const campaign = buildPopulatedCampaign();
      const old = limits('ares', 1, { crewRole: CampaignPersonnelRole.PILOT });
      store.setState({
        campaign: { ...campaign, unitMaxStates: { ares: old } },
      });
      const before = store.getState().campaign;
      const roster = useCampaignRosterStore.getState();
      roster.addUnit(projection({ unitId: 'ares', unitRef: ares.id }));
      roster.addUnit(canonicalRow);
      jest.mocked(fetchAssignedDesign).mockResolvedValue({
        kind: 'bound',
        unitSource: 'canonical',
        design: ares as never,
        digest: CANONICAL_DIGEST,
      });
      expect(crewSeats(old)).toBe(1);

      await readMechCrews(['ares']);
      expect(crewSeats(old)).toBe(3);
      await readMechCrews(['ares']);

      // Once, and only the unit asked for.
      expect(fetchAssignedDesign).toHaveBeenCalledTimes(1);
      expect(store.getState().campaign).toBe(before);
    });

    it('keeps the legacy fallback only for a truly unbound unit', async () => {
      jest.mocked(customUnitApiService.getVersion).mockResolvedValue({
        version: 1,
        savedAt: '3025-01-01',
        notes: null,
        revertSource: null,
        data: savedCustom as unknown as IFullUnit,
      });
      // Its price, running costs and trade are known, so nothing is read again.
      const existing = {
        'unit-1': limits('unit-1', 99, {
          newPrice: {
            cBills: 1,
            upkeep: {
              tons: 50,
              runningCosts: {
                spareParts: 500,
                ammunition: 0,
                fuel: 0,
                hydrogenMade: 280,
              },
            },
          },
          crewRole: CampaignPersonnelRole.PILOT,
          mechCrew: null,
        }),
      };

      const next = await prepareCampaignUnitMaxStates(
        [canonicalRow, customRow],
        existing,
        'camp-1',
      );

      expect(next?.['unit-1']).toBe(existing['unit-1']);
      expect(next?.['unit-custom']?.designRevision).toEqual({
        unitRef: CUSTOM_REF,
        version: 1,
      });
      expect(next?.['unit-custom']?.assignedCopy).toBeUndefined();
      expect(next?.['unit-custom']?.maxArmorPerLocation.left_arm).toBe(30);
      expect(customUnitApiService.getVersion).toHaveBeenCalledWith(
        CUSTOM_REF,
        1,
      );
      expect(
        await prepareCampaignUnitMaxStates([canonicalRow], existing, 'camp-1'),
      ).toBe(existing);

      // A save from before the trade was kept takes it, and nothing else.
      const { crewRole: _trade, ...older } = existing['unit-1'];
      expect(
        await prepareCampaignUnitMaxStates(
          [canonicalRow],
          { 'unit-1': older },
          'camp-1',
        ),
      ).toEqual(existing);
    });

    it('keeps the exact-version path before the wizard has a server row', async () => {
      answerWithAssignedCopies();
      jest.mocked(customUnitApiService.getVersion).mockResolvedValue({
        version: 1,
        savedAt: '3025-01-01',
        notes: null,
        revertSource: null,
        data: savedCustom as unknown as IFullUnit,
      });
      seedCampaign();
      useCampaignRosterStore.getState().addUnit(customRow);

      await ensureCampaignUnitMaxStates();

      const saved = store.getState().campaign?.unitMaxStates?.['unit-custom'];
      expect(saved?.designRevision).toEqual({
        unitRef: CUSTOM_REF,
        version: 1,
      });
      expect(saved?.assignedCopy).toBeUndefined();
      expect(fetchAssignedDesign).not.toHaveBeenCalled();
    });

    it('reads the copy for a stored roster on load, even with the built-in gone', async () => {
      const persisted = buildPopulatedCampaign();
      const envelope = buildSerializedCampaign(persisted, 'device-y', 3, {
        campaignId: persisted.id,
        units: [canonicalRow],
        pilots: [],
        missions: [],
        activeMissionId: null,
        missionCount: 0,
      });
      jest.spyOn(global, 'fetch').mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => envelope,
      } as Response);
      canonicalMock.__clearUnits();
      answerWithAssignedCopies();

      expect(
        await useCampaignPersistenceStore.getState().loadCampaign(persisted.id),
      ).toBe(true);

      expect(fetchAssignedDesign).toHaveBeenCalledWith(
        persisted.id,
        canonicalRow,
      );
      expect(
        store.getState().campaign?.unitMaxStates?.['unit-1']?.assignedCopy
          ?.digest,
      ).toBe(CANONICAL_DIGEST);
    });
  });
});
