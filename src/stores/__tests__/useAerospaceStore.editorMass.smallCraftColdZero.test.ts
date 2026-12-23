/**
 * Small Craft transporter facts through the SQLite library and live store crew
 * edits. The pinned references are on the engine's
 * `editorMass.smallCraftColdZero.test.ts`.
 */

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { getEditorLibraryFingerprint } from '@/unit-editor/unitSaveStateAdapters';
import {
  loadCanonicalState,
  saveAndColdReopen,
} from '@/utils/construction/aerospace/__tests__/editorMass.smallCraftColdZero.test-helpers';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import {
  computeAerospaceEditorMass,
  type AerospaceEditorSourceOnlyFacts,
} from '@/utils/construction/aerospace/editorMass';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: jest.requireActual(
    '@/__tests__/helpers/officialEquipmentDiskReader.test-helpers',
  ).readOfficialEquipmentJson,
}));

jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: {
    getById: jest.fn(),
    create: jest.fn(),
    save: jest.fn(),
  },
}));

describe('Small Craft explicit empty transporters vs absent facts across save and cold reopen', () => {
  afterEach(() => {
    resetSQLiteService();
    jest.clearAllMocks();
  });

  it('preserves explicit transporters: [] on <=25t bayless Small Craft across JSON save, cold reopen, second save, and SQLite UnitLoaderService', async () => {
    const escapePod = await loadCanonicalState(
      'Escape Pod.json',
      'escape-pod-cold-zero',
    );
    const baylessEmpty: AerospaceState = {
      ...escapePod,
      bays: [],
      transporters: [],
    };

    const liveMass = computeAerospaceEditorMass(baylessEmpty);
    expect(liveMass.available).toBe(true);
    if (!liveMass.available) return;
    expect(liveMass.terms.getWeightQuarters).toBe(0);
    expect(liveMass.terms.getWeightCarryingSpace).toBe(0);
    expect(liveMass.exact).toBe(2.5);
    expect(liveMass.used).toBe(2.5);
    expect(liveMass.remaining).toBe(2.5);

    // First save -> JSON -> cold reopen
    const first = await saveAndColdReopen(
      baylessEmpty,
      'custom-escape-pod-empty-1',
    );
    expect(Object.hasOwn(first.savedJson, 'transporters')).toBe(true);
    expect(first.savedJson.transporters).toEqual([]);
    expect(first.reopened.transporters).toEqual([]);
    expect(first.reopened.transporters).not.toBe(first.savedJson.transporters);
    expect(first.reopened.bays).toEqual([]);

    const reopenedMass = computeAerospaceEditorMass(first.reopened);
    expect(reopenedMass.available).toBe(true);
    if (!reopenedMass.available) return;
    expect(reopenedMass.terms).toEqual(liveMass.terms);
    expect(reopenedMass.exact).toBe(2.5);
    expect(reopenedMass.used).toBe(2.5);
    expect(reopenedMass.remaining).toBe(2.5);

    // Second save -> cold reopen remains identical
    const second = await saveAndColdReopen(
      first.reopened,
      'custom-escape-pod-empty-2',
    );
    expect(Object.hasOwn(second.savedJson, 'transporters')).toBe(true);
    expect(second.savedJson.transporters).toEqual([]);
    expect(second.reopened.transporters).toEqual([]);
    const secondMass = computeAerospaceEditorMass(second.reopened);
    expect(secondMass.available).toBe(true);
    if (secondMass.available) {
      expect(secondMass.exact).toBe(2.5);
      expect(secondMass.terms.getWeightQuarters).toBe(0);
    }

    // Production SQLite UnitRepository -> UnitLoaderService.loadCustomUnit path
    getSQLiteService({ path: ':memory:' }).initialize();
    const repository = new UnitRepository();
    const created = repository.create({
      chassis: baylessEmpty.chassis,
      variant: baylessEmpty.model,
      data: first.savedJson,
    });
    if (!created.success) throw new Error(created.error.message);
    jest
      .mocked(customUnitApiService.getById)
      .mockResolvedValue(JSON.parse(repository.getById(created.data.id)!.data));
    const loaded = await new UnitLoaderService().loadCustomUnit(
      created.data.id,
      'aerospace',
    );
    expect(loaded.familyState?.store).toBe('aerospace');
    if (loaded.familyState?.store !== 'aerospace') return;
    expect(loaded.familyState.state.transporters).toEqual([]);
    const sqliteMass = computeAerospaceEditorMass(loaded.familyState.state);
    expect(sqliteMass.available).toBe(true);
    if (sqliteMass.available) {
      expect(sqliteMass.exact).toBe(2.5);
      expect(sqliteMass.terms.getWeightQuarters).toBe(0);
    }

    // Library fingerprint distinguishes explicit [] from absent undefined
    const baylessAbsent: AerospaceState = {
      ...escapePod,
      bays: [],
      transporters: undefined,
    };
    expect(
      getEditorLibraryFingerprint({ store: 'aerospace', state: baylessEmpty }),
    ).not.toBe(
      getEditorLibraryFingerprint({ store: 'aerospace', state: baylessAbsent }),
    );
  });

  it('aligns present non-quarters transporters and edited crew across save and cold reopen for <=25t and >25t', async () => {
    // 1. <=25t Escape Pod & Life Boat: present non-quarters cargo bay stays exact across cold reopen
    for (const [fileName, unitId, expectedExact, expectedCargo] of [
      ['Escape Pod.json', 'escape-pod-non-q', 2.98, 0.48],
      ['Life Boat.json', 'life-boat-non-q', 2.85, 1.85],
    ] as const) {
      const state = await loadCanonicalState(fileName, unitId);
      const { savedJson, reopened } = await saveAndColdReopen(
        state,
        `custom-${unitId}`,
      );
      expect(savedJson.transporters).toEqual(state.transporters);
      expect(reopened.transporters).toEqual(state.transporters);
      const mass = computeAerospaceEditorMass(reopened);
      expect(mass.available).toBe(true);
      if (mass.available) {
        expect(mass.exact).toBe(expectedExact);
        expect(mass.terms.getWeightQuarters).toBe(0);
        expect(mass.terms.getWeightCarryingSpace).toBe(expectedCargo);
      }
    }

    // 2. >25t Astrolux (bays + quarters) after setCrew: non-quarters cargo remains, quarters stay incomplete across cold reopen
    const astrolux = await loadCanonicalState(
      "'Astrolux' Staryacht LC-100.json",
      'astrolux-edited-crew',
    );
    const astroluxStore = createAerospaceStore(astrolux);
    astroluxStore.getState().setCrew(makeSmallCraftCrew(5, 2, 0));
    const editedAstrolux = astroluxStore.getState();
    expect(editedAstrolux.transporters).toEqual(['cargobay:6.0:1:4::-1:0']);
    const astroluxReopened = await saveAndColdReopen(
      editedAstrolux,
      'custom-astrolux-edited-crew',
    );
    expect(astroluxReopened.reopened.transporters).toEqual([
      'cargobay:6.0:1:4::-1:0',
    ]);
    for (const candidate of [editedAstrolux, astroluxReopened.reopened]) {
      const mass = computeAerospaceEditorMass(candidate);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
        expect(mass.terms?.getWeightQuarters).toBeUndefined();
      }
    }

    // 3. >25t Aquarius Escort (quarters-only) after setCrew: transporters become undefined, omitted on save, incomplete on reopen
    const aquarius = await loadCanonicalState(
      'Aquarius Escort.json',
      'aquarius-edited-crew',
    );
    const aquariusStore = createAerospaceStore(aquarius);
    aquariusStore.getState().setCrew(makeSmallCraftCrew(8, 0, 0));
    const editedAquarius = aquariusStore.getState();
    expect(editedAquarius.transporters).toBeUndefined();
    const aquariusReopened = await saveAndColdReopen(
      editedAquarius,
      'custom-aquarius-edited-crew',
    );
    expect(Object.hasOwn(aquariusReopened.savedJson, 'transporters')).toBe(
      false,
    );
    expect(aquariusReopened.reopened.transporters).toBeUndefined();
    for (const candidate of [editedAquarius, aquariusReopened.reopened]) {
      const mass = computeAerospaceEditorMass(candidate);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
      }
    }

    // 4. <=25t explicit [] after live setCrew (untouched store action strips [] -> undefined): live & cold reopen agree
    const escapePod = await loadCanonicalState(
      'Escape Pod.json',
      'escape-pod-empty-crew-edit',
    );
    const emptyPodStore = createAerospaceStore({
      ...escapePod,
      bays: [],
      transporters: [],
    });
    emptyPodStore.getState().setCrew(makeSmallCraftCrew(2, 0, 0));
    const editedEmptyPod = emptyPodStore.getState();
    expect(editedEmptyPod.transporters).toBeUndefined();
    const editedEmptyPodReopened = await saveAndColdReopen(
      editedEmptyPod,
      'custom-empty-pod-edited-crew',
    );
    expect(
      Object.hasOwn(editedEmptyPodReopened.savedJson, 'transporters'),
    ).toBe(false);
    expect(editedEmptyPodReopened.reopened.transporters).toBeUndefined();
    for (const candidate of [editedEmptyPod, editedEmptyPodReopened.reopened]) {
      const mass = computeAerospaceEditorMass(candidate);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
      }
    }

    // 5. <=25t explicit [] with sourceOnly baselineCrew: exact when unedited, incomplete after crew divergence across cold reopen
    const { reopened: reopenedBayless } = await saveAndColdReopen(
      { ...escapePod, bays: [], transporters: [] },
      'custom-empty-pod-baseline',
    );
    const sourceOnly: AerospaceEditorSourceOnlyFacts = {
      baselineCrew: { crew: 1, passengers: 0, marines: 0 },
    };
    expect(
      computeAerospaceEditorMass(reopenedBayless, { sourceOnly }).available,
    ).toBe(true);
    const diverged = computeAerospaceEditorMass(
      { ...reopenedBayless, crew: makeSmallCraftCrew(2, 0, 0) },
      { sourceOnly },
    );
    expect(diverged.available).toBe(false);
    if (!diverged.available) {
      expect(diverged.gaps.map((g) => g.code)).toContain(
        'missing-small-craft-quarters',
      );
    }
  });
});
