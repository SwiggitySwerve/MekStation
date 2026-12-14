/**
 * Focused tests for portable uniform BattleMech `armor.paidTonnage` serialization,
 * cold reopen, live mass, and over-allocation validation.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `verifier/TestEntity.java:584-586,600-616,1017-1021` (`getWeightArmor` =
 *     `getLabArmorTonnage` for uniform vs `getWeightAllocatedArmor` for patchwork)
 *   - `verifier/TestMek.java:705-709` (`!hasPatchworkArmor() && getLabTotalArmorPoints() < getTotalOArmor()`)
 *   - `loaders/BLKFile.java:1371-1372` (explicit paid armor weight written only on divergence)
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ui/mek/BMStructureTab.java:1597-1604` (uniform preserves paid tonnage; patchwork derives from points)
 */

import fs from 'node:fs';
import path from 'node:path';

import type { IRawSerializedUnit } from '@/services/units/unitLoaderService/types';
import type { ISerializedUnit } from '@/types/unit/UnitSerialization';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { getUnitFactory } from '@/services/units/UnitFactoryService';
import { calculateArmorTonnage } from '@/services/units/unitLoaderService/armorCalculations';
import { normalizeUnitConfiguration } from '@/services/units/unitLoaderService/normalizeUnitConfiguration';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { initializeUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { validateUnit } from '@/services/validation/UnitValidationOrchestrator';
import { getUnitLibraryFingerprint } from '@/stores/unit/unitEditSnapshot';
import { createUnitStore } from '@/stores/useUnitStore';
import {
  createEmptyArmorAllocation,
  getTotalAllocatedArmor,
} from '@/types/construction/ArmorAllocation';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import {
  getEditorSaveEra,
  serializeCustomUnitState,
} from '@/utils/serialization/CustomUnitSerializer';
import { validateBattleMechArmorLimits } from '@/utils/validation/mechArmorValidation';
import {
  getMechConstructionSelections,
  projectMechValidation,
  projectMechWeight,
} from '@/utils/validation/mechValidationProjection';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      fs.readFileSync(
        path.join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

type SerializedWithPaidArmor = ReturnType<typeof serializeCustomUnitState> & {
  readonly armor: ISerializedUnit['armor'] & { readonly paidTonnage?: number };
};

function loadCatalogMech(relPath: string) {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/battlemechs', relPath),
      'utf8',
    ),
  ) as IRawSerializedUnit;
  const loader = new UnitLoaderService();
  const state = loader.mapToUnitState(raw, true);
  return { loader, raw, state, store: createUnitStore(state) };
}

function saveMech(
  state: ReturnType<UnitLoaderService['mapToUnitState']>,
  id = 'paid-armor-test',
): SerializedWithPaidArmor {
  return serializeCustomUnitState(state, {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: getEditorSaveEra(state),
  }) as SerializedWithPaidArmor;
}

function coldReopen(loader: UnitLoaderService, saved: SerializedWithPaidArmor) {
  const wire = parseUnit(JSON.parse(JSON.stringify(saved)));
  return loader.mapToUnitState(wire, false);
}

function measureEditorMass(
  state: ReturnType<UnitLoaderService['mapToUnitState']>,
) {
  const selections = getMechConstructionSelections(state);
  const { weights } = getEditorMechWeight(
    state.tonnage,
    selections,
    state.armorTonnage,
    state.configuration,
  );
  const weight = projectMechWeight(state, weights.totalStructuralWeight);
  return {
    armorWeight: weights.armorWeight,
    totalWeight: weight.allocatedWeight,
    isValid: weight.isValid,
    totalStructuralWeight: weights.totalStructuralWeight,
  };
}

describe('BattleMech portable uniform armor.paidTonnage', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
    initializeUnitValidationRules();
  });

  it('omits armor.paidTonnage when uniform paid tonnage matches allocated weight (Atlas AS7-D stock & binary64 noise)', () => {
    const { state } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    expect(state.armorTonnage).toBe(19);

    const stockSaved = saveMech(state, 'atlas-stock');
    expect('paidTonnage' in stockSaved.armor).toBe(false);
    expect(stockSaved.armor.paidTonnage).toBeUndefined();

    // Binary64 noise around exact 19.0 t is not a meaningful divergence.
    const noisySaved = saveMech(
      { ...state, armorTonnage: 19 + 1e-14 },
      'atlas-noise',
    );
    expect('paidTonnage' in noisySaved.armor).toBe(false);
  });

  it('writes armor.paidTonnage on under-allocated point edits, restores paid tons and point edits on reopen, and omits it again once re-matched', () => {
    const { loader, store } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    // Reduce CT from 47/14 to 0/0 -> 243 pts (15.5 t allocated), while 19.0 t stays paid.
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 0, 0);
    expect(store.getState().armorTonnage).toBe(19);
    expect(
      getTotalAllocatedArmor(
        store.getState().armorAllocation,
        store.getState().configuration,
      ),
    ).toBe(243);

    const saved = saveMech(store.getState(), 'atlas-under');
    expect(saved.armor.paidTonnage).toBe(19);

    const fingerprintBeforeReopen = getUnitLibraryFingerprint(store.getState());
    const reopened = coldReopen(loader, saved);

    expect(reopened.armorTonnage).toBe(19);
    expect(reopened.armorAllocation[MechLocation.CENTER_TORSO]).toBe(0);
    expect(reopened.armorAllocation.centerTorsoRear).toBe(0);
    expect(
      getTotalAllocatedArmor(reopened.armorAllocation, reopened.configuration),
    ).toBe(243);
    expect(getUnitLibraryFingerprint(reopened)).toBe(fingerprintBeforeReopen);

    // Live editor mass and serialized UnitFactoryService mass both charge paid 19 t (100 t total).
    const editorMass = measureEditorMass(reopened);
    expect(editorMass.armorWeight).toBe(19);
    expect(editorMass.totalWeight).toBe(100);
    expect(editorMass.isValid).toBe(true);

    const factoryResult = getUnitFactory().createFromSerialized(
      JSON.parse(JSON.stringify(saved)) as ISerializedUnit,
    );
    expect(factoryResult.success).toBe(true);
    expect(factoryResult.unit?.totalWeight).toBe(100);

    // Restoring CT back to 47/14 (304 pts = 19 t) removes divergence -> paidTonnage omitted again.
    const reopenedStore = createUnitStore(reopened);
    reopenedStore
      .getState()
      .setLocationArmor(MechLocation.CENTER_TORSO, 47, 14);
    const rematchedSaved = saveMech(
      reopenedStore.getState(),
      'atlas-rematched',
    );
    expect('paidTonnage' in rematchedSaved.armor).toBe(false);
  });

  it('persists and restores paid tonnage after clearAllArmor so autoAllocateArmor uses the paid budget on reopen', () => {
    const { loader, store } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    store.getState().clearAllArmor();
    expect(store.getState().armorTonnage).toBe(19);

    const saved = saveMech(store.getState(), 'atlas-cleared');
    expect(saved.armor.paidTonnage).toBe(19);

    const reopened = coldReopen(loader, saved);
    expect(reopened.armorTonnage).toBe(19);
    expect(
      getTotalAllocatedArmor(reopened.armorAllocation, reopened.configuration),
    ).toBe(0);

    const reopenedStore = createUnitStore(reopened);
    reopenedStore.getState().autoAllocateArmor();
    expect(
      getTotalAllocatedArmor(
        reopenedStore.getState().armorAllocation,
        reopenedStore.getState().configuration,
      ),
    ).toBe(304);
  });

  it('persists and restores explicit paidTonnage: 0 when points are allocated and still enforces over-allocation validation', () => {
    const { loader, store } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    store.getState().setArmorTonnage(0);
    expect(store.getState().armorTonnage).toBe(0);

    const saved = saveMech(store.getState(), 'atlas-zero-paid');
    expect('paidTonnage' in saved.armor).toBe(true);
    expect(saved.armor.paidTonnage).toBe(0);
    expect(Object.is(saved.armor.paidTonnage, -0)).toBe(false);

    const reopened = coldReopen(loader, saved);
    expect(reopened.armorTonnage).toBe(0);
    expect(
      getTotalAllocatedArmor(reopened.armorAllocation, reopened.configuration),
    ).toBe(304);

    // Mass charges explicit paid 0 t (100 - 19 = 81 t).
    const editorMass = measureEditorMass(reopened);
    expect(editorMass.armorWeight).toBe(0);
    expect(editorMass.totalWeight).toBe(81);

    const factoryResult = getUnitFactory().createFromSerialized(
      JSON.parse(JSON.stringify(saved)) as ISerializedUnit,
    );
    expect(factoryResult.success).toBe(true);
    expect(factoryResult.unit?.totalWeight).toBe(81);

    // Over-allocation validation (TestMek.java:705-709) MUST still fail for 304 pts > 0 available.
    const armorIssues = validateBattleMechArmorLimits({
      tonnage: reopened.tonnage,
      configuration: reopened.configuration,
      armorAllocation: reopened.armorAllocation,
      armorTonnage: reopened.armorTonnage,
      armorType: reopened.armorType,
    });
    expect(armorIssues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'over-allocation',
          allocatedPoints: 304,
          availablePoints: 0,
          armorTonnage: 0,
        }),
      ]),
    );

    const validatable = projectMechValidation(reopened, {
      totalStructuralWeight: editorMass.totalStructuralWeight,
      equipmentRegistryReady: true,
      equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
    });
    const validation = validateUnit(validatable);
    expect(validation.isValid).toBe(false);
    expect(
      validation.results.some(
        (rule) =>
          rule.ruleId === 'VAL-BM-013' &&
          rule.errors.some((error) => error.field === 'armorTonnage'),
      ),
    ).toBe(true);

    // When both points and paid tonnage are 0, there is no divergence -> omit paidTonnage.
    const reopenedStore = createUnitStore(reopened);
    reopenedStore.getState().clearAllArmor();
    const zeroBothSaved = saveMech(reopenedStore.getState(), 'atlas-zero-both');
    expect('paidTonnage' in zeroBothSaved.armor).toBe(false);
    expect(coldReopen(loader, zeroBothSaved).armorTonnage).toBe(0);
  });

  it('persists and restores over-allocated non-zero paid tonnage and non-half-ton explicit paid tonnage without rounding', () => {
    const { loader, store } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    store.getState().setArmorTonnage(15);
    const savedOver = saveMech(store.getState(), 'atlas-15t');
    expect(savedOver.armor.paidTonnage).toBe(15);

    const reopenedOver = coldReopen(loader, savedOver);
    expect(reopenedOver.armorTonnage).toBe(15);
    expect(measureEditorMass(reopenedOver).armorWeight).toBe(15);

    const issues = validateBattleMechArmorLimits({
      tonnage: reopenedOver.tonnage,
      configuration: reopenedOver.configuration,
      armorAllocation: reopenedOver.armorAllocation,
      armorTonnage: reopenedOver.armorTonnage,
      armorType: reopenedOver.armorType,
    });
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'over-allocation',
          allocatedPoints: 304,
          availablePoints: 240,
          armorTonnage: 15,
        }),
      ]),
    );

    // Non-half-ton explicit value is preserved verbatim without a new rounding rule.
    store.getState().setArmorTonnage(18.75);
    const savedFractional = saveMech(store.getState(), 'atlas-18.75t');
    expect(savedFractional.armor.paidTonnage).toBe(18.75);
    expect(coldReopen(loader, savedFractional).armorTonnage).toBe(18.75);
  });

  it('preserves stock bytes and supports divergent paidTonnage for read-only uniform armor (Mackie MSK-6S PRIMITIVE)', () => {
    const { loader, store } = loadCatalogMech(
      '1-age-of-war/standard/Mackie MSK-6S.json',
    );
    expect(store.getState().armorTonnage).toBe(20);
    expect(store.getState().bvContext?.source.armor?.type).toBe('PRIMITIVE');

    // Unedited stock omits paidTonnage.
    const stockSaved = saveMech(store.getState(), 'mackie-stock');
    expect('paidTonnage' in stockSaved.armor).toBe(false);

    // Lowering CT armor preserves 20 t paid PRIMITIVE armor through save and reopen.
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 0, 0);
    const saved = saveMech(store.getState(), 'mackie-under');
    expect(saved.armor.type).toBe('PRIMITIVE');
    expect(saved.armor.paidTonnage).toBe(20);

    const reopened = coldReopen(loader, saved);
    expect(reopened.armorTonnage).toBe(20);
    expect(reopened.bvContext?.source.armor?.type).toBe('PRIMITIVE');
  });

  it('never writes paidTonnage on patchwork BattleMechs and ignores injected paidTonnage on reopen (Victor VTR-9K2 St. James)', () => {
    const { loader, raw, store } = loadCatalogMech(
      '5-civil-war/standard/Victor VTR-9K2 (St. James).json',
    );
    expect(store.getState().armorTonnage).toBe(14.5);

    const stockSaved = saveMech(store.getState(), 'victor-stock');
    expect('paidTonnage' in stockSaved.armor).toBe(false);

    // Even if a corrupted state object carries a divergent armorTonnage on patchwork, serializer omits paidTonnage.
    const corruptedPatchworkState = { ...store.getState(), armorTonnage: 99 };
    const savedCorrupted = saveMech(
      corruptedPatchworkState,
      'victor-corrupted-paid',
    );
    expect('paidTonnage' in savedCorrupted.armor).toBe(false);

    // Even if a raw patchwork payload contains paidTonnage, loader/normalizer ignores it (TestEntity.java:1017-1018).
    const injectedPatchwork: IRawSerializedUnit = {
      ...raw,
      armor: {
        ...raw.armor!,
        paidTonnage: 99,
      } as IRawSerializedUnit['armor'],
    };
    const reopened = loader.mapToUnitState(injectedPatchwork, false);
    expect(reopened.armorTonnage).toBe(14.5);
    expect(normalizeUnitConfiguration(injectedPatchwork, []).armorTonnage).toBe(
      14.5,
    );
  });

  it('uses active configuration locations (ignoring dormant legs) when deciding paidTonnage divergence', () => {
    const { state } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    // Add dormant Tripod/Quad points onto a Biped state; active Biped weight is still 19 t == armorTonnage.
    const withDormant = {
      ...state,
      configuration: MechConfiguration.BIPED,
      armorAllocation: {
        ...state.armorAllocation,
        [MechLocation.CENTER_LEG]: 40,
        [MechLocation.FRONT_LEFT_LEG]: 40,
      },
    };
    const saved = saveMech(withDormant, 'atlas-dormant');
    expect('paidTonnage' in saved.armor).toBe(false);
  });

  it('fails closed on invalid explicit paidTonnage in calculateArmorTonnage and omits non-finite paidTonnage on save', () => {
    const allocation = createEmptyArmorAllocation();
    allocation[MechLocation.CENTER_TORSO] = 32; // 2 t Standard

    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -0.5]) {
      const result = calculateArmorTonnage(
        allocation,
        ArmorTypeEnum.STANDARD,
        MechConfiguration.BIPED,
        { type: 'STANDARD', paidTonnage: bad } as IRawSerializedUnit['armor'],
      );
      expect(Number.isNaN(result)).toBe(true);
    }

    const { state } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    const savedBad = saveMech(
      { ...state, armorTonnage: Number.NaN },
      'atlas-nan-paid',
    );
    expect('paidTonnage' in savedBad.armor).toBe(false);
  });

  describe('isolated in-memory mutant kills', () => {
    afterEach(() => {
      jest.dontMock('@/services/units/unitLoaderService/paidArmorTonnage');
    });

    it('kills a truthiness mutant that drops explicit paidTonnage: 0 on reopen', () => {
      const { store } = loadCatalogMech(
        '2-star-league/standard/Atlas AS7-D.json',
      );
      store.getState().setArmorTonnage(0);
      const savedZero = saveMech(store.getState(), 'mutant-zero');
      expect(savedZero.armor.paidTonnage).toBe(0);

      let mutatedTonnage = Number.NaN;
      jest.isolateModules(() => {
        const real = jest.requireActual<
          typeof import('@/services/units/unitLoaderService/paidArmorTonnage')
        >('@/services/units/unitLoaderService/paidArmorTonnage');
        jest.doMock(
          '@/services/units/unitLoaderService/paidArmorTonnage',
          () => ({
            ...real,
            resolveExplicitUniformPaidArmorTonnage: (
              armorType: Parameters<
                typeof real.resolveExplicitUniformPaidArmorTonnage
              >[0],
              source: Parameters<
                typeof real.resolveExplicitUniformPaidArmorTonnage
              >[1],
            ) => {
              if (!source?.paidTonnage) return undefined;
              return real.resolveExplicitUniformPaidArmorTonnage(
                armorType,
                source,
              );
            },
          }),
        );
        const { normalizeUnitConfiguration: mutatedNormalize } =
          jest.requireActual<
            typeof import('@/services/units/unitLoaderService/normalizeUnitConfiguration')
          >('@/services/units/unitLoaderService/normalizeUnitConfiguration');
        mutatedTonnage = mutatedNormalize(
          JSON.parse(JSON.stringify(savedZero)) as IRawSerializedUnit,
          [],
        ).armorTonnage;
      });
      // Mutant drops 0 and falls back to allocated 19 t, proving the test kills it.
      expect(mutatedTonnage).toBe(19);
      expect(mutatedTonnage).not.toBe(0);
    });

    it('kills an always-emit serializer mutant that adds paidTonnage to matching stock saves', () => {
      const { state } = loadCatalogMech(
        '2-star-league/standard/Atlas AS7-D.json',
      );
      let emittedKey = false;
      jest.isolateModules(() => {
        const real = jest.requireActual<
          typeof import('@/services/units/unitLoaderService/paidArmorTonnage')
        >('@/services/units/unitLoaderService/paidArmorTonnage');
        jest.doMock(
          '@/services/units/unitLoaderService/paidArmorTonnage',
          () => ({
            ...real,
            getSerializablePaidArmorTonnage: (paidTonnage: number) =>
              paidTonnage,
          }),
        );
        const { serializeCustomUnitState: mutatedSerialize } =
          jest.requireActual<
            typeof import('@/utils/serialization/CustomUnitSerializer')
          >('@/utils/serialization/CustomUnitSerializer');
        const saved = mutatedSerialize(state, {
          id: 'mutant-stock',
          chassis: state.chassis,
          variant: state.model,
          era: getEditorSaveEra(state),
        });
        emittedKey = 'paidTonnage' in saved.armor;
      });
      expect(emittedKey).toBe(true);
    });

    it('kills a patchwork-leak mutant that honors paidTonnage on PATCHWORK BattleMechs', () => {
      const { raw } = loadCatalogMech(
        '5-civil-war/standard/Victor VTR-9K2 (St. James).json',
      );
      const injected: IRawSerializedUnit = {
        ...raw,
        armor: {
          ...raw.armor!,
          paidTonnage: 99,
        } as IRawSerializedUnit['armor'],
      };
      let mutatedTonnage = Number.NaN;
      jest.isolateModules(() => {
        const real = jest.requireActual<
          typeof import('@/services/units/unitLoaderService/paidArmorTonnage')
        >('@/services/units/unitLoaderService/paidArmorTonnage');
        jest.doMock(
          '@/services/units/unitLoaderService/paidArmorTonnage',
          () => ({
            ...real,
            resolveExplicitUniformPaidArmorTonnage: (
              _armorType: unknown,
              source?: { readonly paidTonnage?: number },
            ) => source?.paidTonnage,
          }),
        );
        const { normalizeUnitConfiguration: mutatedNormalize } =
          jest.requireActual<
            typeof import('@/services/units/unitLoaderService/normalizeUnitConfiguration')
          >('@/services/units/unitLoaderService/normalizeUnitConfiguration');
        mutatedTonnage = mutatedNormalize(injected, []).armorTonnage;
      });
      expect(mutatedTonnage).toBe(99);
      expect(mutatedTonnage).not.toBe(14.5);
    });

    it('kills an allocated-only CalculationService mutant that ignores paid uniform armor weight', () => {
      const { store } = loadCatalogMech(
        '2-star-league/standard/Atlas AS7-D.json',
      );
      store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 0, 0);
      const saved = saveMech(store.getState(), 'mutant-calc');
      const loader = new UnitLoaderService();
      const reopened = coldReopen(loader, saved);

      let mutatedWeight = Number.NaN;
      jest.isolateModules(() => {
        const real = jest.requireActual<
          typeof import('@/services/units/unitLoaderService/paidArmorTonnage')
        >('@/services/units/unitLoaderService/paidArmorTonnage');
        jest.doMock(
          '@/services/units/unitLoaderService/paidArmorTonnage',
          () => ({
            ...real,
            resolveExplicitUniformPaidArmorTonnage: () => undefined,
          }),
        );
        const { buildEditableMechProjectionInput, projectEditableMech } =
          jest.requireActual<
            typeof import('@/services/construction/editableMechProjection')
          >('@/services/construction/editableMechProjection');
        const { calculateEditableArmorWeight: mutatedCalc } =
          jest.requireActual<
            typeof import('@/services/construction/CalculationService.calculations')
          >('@/services/construction/CalculationService.calculations');
        mutatedWeight = mutatedCalc(
          projectEditableMech(buildEditableMechProjectionInput(reopened), 3),
        );
      });
      // Mutant returns allocated 15.5 t instead of paid 19 t.
      expect(mutatedWeight).toBe(15.5);
      expect(mutatedWeight).not.toBe(19);
    });
  });
});
