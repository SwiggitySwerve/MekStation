/**
 * Save and cold-reopen proof for Small Craft explicit empty `transporters: []`
 * vs absent `transporters: undefined` vs present non-quarters transporters and
 * edited crew across the `<= 25 t` and `> 25 t` boundaries.
 *
 * Pinned MegaMek (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `TestSmallCraft.java:69` (`MINIMUM_CREW_AND_QUARTERS_THRESHOLD_TONS = 25.0`)
 * - `TestSmallCraft.java:340-342` (`requiresMinimumCrewAndQuarters`)
 * - `TestSmallCraft.java:775-813` (`correctCrew` exemption `<= 25 t`, requirement `> 25 t`)
 * - `TestSmallCraft.java:837-855` (`calculateWeightExact`)
 * - `TestAero.java:1166-1174` (`getWeightQuarters`)
 * - `BLKSmallCraftFile.java:77-100,195` & `BLKFile.java:858-878,1547-1580`
 *
 * Pinned MegaMekLab (`62bf19360382049e2e6a1e8f24e859e27bdc5878`):
 * - `AeroUtil.java:314-345,361-366` (`removeQuarters` for `<= 25 t`)
 */

import fs from 'node:fs';
import path from 'node:path';

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { loadUnitDefinition } from '@/services/units/unitLoaderService/loadUnitDefinition';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { UnitRepository } from '@/services/units/UnitRepository';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { TechBase } from '@/types/enums/TechBase';
import { BayType } from '@/types/unit/CapitalShipInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import { getEditorLibraryFingerprint } from '@/unit-editor/unitSaveStateAdapters';
import {
  getSaveEra,
  serializeCustomAerospaceState,
} from '@/utils/serialization/CustomUnitSerializer';

import { makeSmallCraftCrew } from '../crewCalculations';
import {
  computeAerospaceEditorMass,
  type AerospaceEditorSourceOnlyFacts,
} from '../editorMass';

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

async function loadCanonicalDefinition(
  fileName: string,
  unitId: string,
): Promise<AerospaceDefinition> {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
  const loaded = await loadUnitDefinition(
    { read: async () => raw },
    { source: 'canonical', id: unitId, family: 'aerospace' },
  );
  if (
    !loaded.success ||
    !isDefinitionForFamily('aerospace', loaded.definition)
  ) {
    throw new Error(`Failed canonical aerospace load for ${fileName}`);
  }
  return loaded.definition;
}

async function loadCanonicalState(
  fileName: string,
  unitId: string,
): Promise<AerospaceState> {
  return mapAerospaceDefinitionToState(
    await loadCanonicalDefinition(fileName, unitId),
    { id: `mapped-${unitId}`, createdAt: 1700000000000 },
  );
}

async function saveAndColdReopen(
  state: AerospaceState,
  customId: string,
): Promise<{
  readonly savedJson: Record<string, unknown>;
  readonly reopened: AerospaceState;
}> {
  const saved = serializeCustomAerospaceState(state, {
    id: customId,
    chassis: state.chassis,
    variant: state.model,
    era: getSaveEra(state.year, undefined),
  });
  const savedJson = JSON.parse(JSON.stringify(saved)) as Record<
    string,
    unknown
  >;
  const loaded = await loadUnitDefinition(
    { read: async () => savedJson },
    { source: 'custom', id: customId, family: 'aerospace' },
  );
  if (
    !loaded.success ||
    !isDefinitionForFamily('aerospace', loaded.definition)
  ) {
    throw new Error(`Failed custom aerospace cold reopen for ${customId}`);
  }
  const reopened = mapAerospaceDefinitionToState(loaded.definition, {
    id: `reopened-${customId}`,
    createdAt: 1700000000000,
  });
  return { savedJson, reopened };
}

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

  it('preserves explicit [] on exact 25t boundary while keeping >25t (25.5t, 30t, 200t) honestly incomplete across save and cold reopen', async () => {
    const escapePod = await loadCanonicalState(
      'Escape Pod.json',
      'escape-pod-boundary',
    );

    // Exact 25t boundary: explicit [] stays available (0t quarters) after cold reopen
    const at25: AerospaceState = {
      ...escapePod,
      tonnage: 25,
      bays: [],
      transporters: [],
    };
    const at25Live = computeAerospaceEditorMass(at25);
    expect(at25Live.available).toBe(true);
    const at25Reopen = await saveAndColdReopen(at25, 'custom-sc-25t-empty');
    expect(at25Reopen.savedJson.transporters).toEqual([]);
    expect(at25Reopen.reopened.transporters).toEqual([]);
    const at25Mass = computeAerospaceEditorMass(at25Reopen.reopened);
    expect(at25Mass.available).toBe(true);
    if (at25Live.available && at25Mass.available) {
      expect(at25Mass.terms.getWeightQuarters).toBe(0);
      expect(at25Mass.terms.getWeightCarryingSpace).toBe(0);
      expect(at25Mass.exact).toBe(at25Live.exact);
    }

    // Above 25t (25.5t, 30t, 200t): explicit [] survives save/reopen as data but mass stays honestly incomplete
    for (const tonnage of [25.5, 30, 200]) {
      const above: AerospaceState = {
        ...escapePod,
        tonnage,
        bays: [],
        transporters: [],
      };
      const live = computeAerospaceEditorMass(above);
      expect(live.available).toBe(false);
      if (!live.available) {
        expect(live.status).toBe('incomplete');
        expect(live.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
        expect(live.terms?.getWeightQuarters).toBeUndefined();
      }

      const { savedJson, reopened } = await saveAndColdReopen(
        above,
        `custom-sc-${tonnage}t-empty`,
      );
      expect(Object.hasOwn(savedJson, 'transporters')).toBe(true);
      expect(savedJson.transporters).toEqual([]);
      expect(reopened.transporters).toEqual([]);

      const cold = computeAerospaceEditorMass(reopened);
      expect(cold.available).toBe(false);
      if (!cold.available) {
        expect(cold.status).toBe('incomplete');
        expect(cold.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
        expect(cold.terms?.getWeightQuarters).toBeUndefined();
      }
    }

    // Editing tonnage 25 -> 30 -> save -> reopen -> 25 retains explicit [] without data loss
    const bumpedTo30 = await saveAndColdReopen(
      { ...at25, tonnage: 30 },
      'custom-sc-25-to-30',
    );
    expect(bumpedTo30.reopened.transporters).toEqual([]);
    const restoredTo25 = computeAerospaceEditorMass({
      ...bumpedTo30.reopened,
      tonnage: 25,
    });
    expect(restoredTo25.available).toBe(true);
    if (restoredTo25.available) {
      expect(restoredTo25.terms.getWeightQuarters).toBe(0);
    }
  });

  it('keeps absent transporters omitted on save and undefined on cold reopen for <=25t, >25t, and new Small Craft', async () => {
    const escapePod = await loadCanonicalState(
      'Escape Pod.json',
      'escape-pod-absent-rt',
    );

    const absentCases: readonly {
      readonly label: string;
      readonly state: AerospaceState;
      readonly expectLossyBays: boolean;
    }[] = [
      {
        label: '5t bayless absent',
        state: { ...escapePod, bays: [], transporters: undefined },
        expectLossyBays: false,
      },
      {
        label: '5t with bay absent',
        state: { ...escapePod, transporters: undefined },
        expectLossyBays: true,
      },
      {
        label: '25t bayless absent',
        state: { ...escapePod, tonnage: 25, bays: [], transporters: undefined },
        expectLossyBays: false,
      },
      {
        label: '25.5t bayless absent',
        state: {
          ...escapePod,
          tonnage: 25.5,
          bays: [],
          transporters: undefined,
        },
        expectLossyBays: false,
      },
      {
        label: 'new default 5t Small Craft',
        state: createDefaultAerospaceState({
          name: 'New Pod',
          tonnage: 5,
          techBase: TechBase.INNER_SPHERE,
          isSmallCraft: true,
        }),
        expectLossyBays: false,
      },
    ];

    for (const testCase of absentCases) {
      const { savedJson, reopened } = await saveAndColdReopen(
        testCase.state,
        `custom-${testCase.label.replace(/[^a-z0-9]+/gi, '-')}`,
      );
      expect(Object.hasOwn(savedJson, 'transporters')).toBe(false);
      expect(Object.hasOwn(reopened, 'transporters')).toBe(false);
      expect(reopened.transporters).toBeUndefined();

      for (const candidate of [testCase.state, reopened]) {
        const mass = computeAerospaceEditorMass(candidate);
        expect(mass.available).toBe(false);
        if (!mass.available) {
          expect(mass.status).toBe('incomplete');
          const codes = mass.gaps.map((g) => g.code);
          expect(codes).toContain('missing-small-craft-quarters');
          if (testCase.expectLossyBays) {
            expect(codes).toContain('lossy-transport-bays');
          }
          expect(mass.terms?.getWeightQuarters).toBeUndefined();
        }
      }
    }
  });

  it('keeps bay mismatch with explicit [] honest across save and cold reopen on <=25t and >25t', async () => {
    const escapePod = await loadCanonicalState(
      'Escape Pod.json',
      'escape-pod-bay-mismatch',
    );
    const cargoBay = [
      { type: BayType.CARGO, capacity: 1.0, doors: 0, bayNumber: 1 },
    ];

    const smallMismatch: AerospaceState = {
      ...escapePod,
      tonnage: 5,
      bays: cargoBay,
      transporters: [],
    };
    const smallReopened = await saveAndColdReopen(
      smallMismatch,
      'custom-sc-5t-mismatch',
    );
    expect(smallReopened.reopened.transporters).toEqual([]);
    for (const candidate of [smallMismatch, smallReopened.reopened]) {
      const mass = computeAerospaceEditorMass(candidate);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toEqual(['lossy-transport-bays']);
        expect(mass.terms?.getWeightQuarters).toBe(0);
        expect(mass.terms?.getWeightCarryingSpace).toBeUndefined();
      }
    }

    const largeMismatch: AerospaceState = {
      ...escapePod,
      tonnage: 50,
      bays: cargoBay,
      transporters: [],
    };
    const largeReopened = await saveAndColdReopen(
      largeMismatch,
      'custom-sc-50t-mismatch',
    );
    expect(largeReopened.reopened.transporters).toEqual([]);
    for (const candidate of [largeMismatch, largeReopened.reopened]) {
      const mass = computeAerospaceEditorMass(candidate);
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toEqual(
          expect.arrayContaining([
            'lossy-transport-bays',
            'missing-small-craft-quarters',
          ]),
        );
        expect(mass.terms?.getWeightQuarters).toBeUndefined();
        expect(mass.terms?.getWeightCarryingSpace).toBeUndefined();
      }
    }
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

  it('preserves invalid-state guards and leaves non-SmallCraft aerospace subtypes untouched', async () => {
    const escapeDef = await loadCanonicalDefinition(
      'Escape Pod.json',
      'escape-pod-invalid-guards',
    );

    // Invalid transporter arrays on Small Craft must stay undefined, never coerced to explicit []
    for (const badTransporters of [
      [''],
      ['', ''],
      [123 as unknown as string],
      null as unknown as string[],
      'cargobay:0.48:0:1::-1:0' as unknown as string[],
    ]) {
      const mapped = mapAerospaceDefinitionToState({
        ...escapeDef,
        transporters: badTransporters,
      });
      expect(mapped.transporters).toBeUndefined();
      const mass = computeAerospaceEditorMass({ ...mapped, bays: [] });
      expect(mass.available).toBe(false);
      if (!mass.available) {
        expect(mass.status).toBe('incomplete');
        expect(mass.gaps.map((g) => g.code)).toContain(
          'missing-small-craft-quarters',
        );
      }
    }

    // Explicit [] on non-SmallCraft aerospace definitions/states keeps existing omission behavior
    for (const [fileName, unitId] of [
      ['Ahab AHB-443.json', 'ahab-empty-t'],
      ['Bluehawk Combat Support Fighter MSF-42.json', 'bluehawk-empty-t'],
      ['King Karnov Transport KC-6.json', 'kc6-empty-t'],
    ] as const) {
      const def = await loadCanonicalDefinition(fileName, unitId);
      const mapped = mapAerospaceDefinitionToState({
        ...def,
        transporters: [],
      });
      expect(mapped.transporters).toBeUndefined();

      const saved = serializeCustomAerospaceState(
        { ...mapped, transporters: [] },
        {
          id: `custom-${unitId}`,
          chassis: mapped.chassis,
          variant: mapped.model,
          era: getSaveEra(mapped.year, undefined),
        },
      );
      expect(Object.hasOwn(saved, 'transporters')).toBe(false);
    }
  });
});
