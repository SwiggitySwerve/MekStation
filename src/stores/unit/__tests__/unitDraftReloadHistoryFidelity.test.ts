/**
 * BattleMech draft reload, edit history, and duplication fidelity for
 * persistent design inputs (`lamType`, `originalBuildYear`) and loader-owned
 * `failedEquipment` / `unrecoveredCriticalSlots` diagnostics.
 *
 * Pinned authority: MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - verifier/TestMek.java:191-200 (LAM standard 10% vs bimodal 15% conversion mass)
 * - loaders/MtfFile.java:335-341 (`original era:` / `originalBuildYear`)
 * - units/Entity.java:351,17365-17370,17917-17926 (`hasOriginalBuildYear`)
 * - verifier/TestEntity.java:1612-1622 (`getIntroYearValidationYears`)
 * - loaders/MtfFile.java:544-552,1189-1203,1224-1241; units/Entity.java:710,5186-5188 (`failedEquipmentList`)
 * - testresources/data/mekfiles/UnitVerifierOptions.xml:43-45 (`mek` ignore list)
 * - verifier/TestEntity.java:1624-1638; verifier/TestMek.java:763 (`showFailedEquip`)
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import {
  parseUnit,
  UnitLoaderService,
} from '@/services/units/unitLoaderService';
import { initializeUnitValidationRules } from '@/services/validation/initializeUnitValidation';
import { getUnitValidationOrchestrator } from '@/services/validation/UnitValidationOrchestrator';
import {
  getUnitEditHistory,
  runUnitEditTransaction,
} from '@/stores/unit/unitEditHistory';
import {
  clearAllStores,
  createAndRegisterUnit,
  createUnitFromFullState,
  duplicateUnit,
  hydrateOrCreateUnit,
  unregisterStore,
} from '@/stores/unitStoreRegistry';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import {
  getEditableUnitSnapshot,
  getUnitDraftFingerprint,
  getUnitEditFingerprint,
  getUnitLibraryFingerprint,
  recordUnitLibrarySave,
} from '@/unit-editor/unitEditSnapshot';
import { type UnitState } from '@/unit-editor/unitState';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import { resolveValidationYears } from '@/utils/construction/validationYear';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import {
  getMechConstructionSelections,
  projectMechValidation,
} from '@/utils/validation/mechValidationProjection';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      readFileSync(
        join(process.cwd(), 'public/data/equipment/official', file),
        'utf8',
      ),
    ),
}));

const waspLamJson = parseUnit(
  JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'public/data/units/battlemechs/5-civil-war/standard/Wasp LAM WSP-110.json',
      ),
      'utf8',
    ),
  ),
);

const atlasJson = parseUnit(
  JSON.parse(
    readFileSync(
      join(
        process.cwd(),
        'public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json',
      ),
      'utf8',
    ),
  ),
);

function editorWeightFor(state: UnitState) {
  return getEditorMechWeight(
    state.tonnage,
    getMechConstructionSelections(state),
    state.armorTonnage,
    state.configuration,
  );
}

function validateMech(state: UnitState) {
  const projected = projectMechValidation(state, {
    equipmentRegistryReady: true,
    equipmentCatalog: getEquipmentLookupService().getAllEquipment(),
    totalStructuralWeight: editorWeightFor(state).weights.totalStructuralWeight,
  });
  return {
    projected,
    result: getUnitValidationOrchestrator().validate(projected),
  };
}

function reloadFromDraft(unitId: string) {
  unregisterStore(unitId);
  return hydrateOrCreateUnit(unitId, {
    name: 'Fallback Reload',
    tonnage: 50,
    techBase: TechBase.INNER_SPHERE,
  });
}

describe('BattleMech draft reload, edit history, and duplication fidelity', () => {
  beforeAll(async () => {
    const registry = getEquipmentRegistry();
    const outcome = await registry.initialize();
    if (outcome !== 'ready') {
      throw new Error(
        `EquipmentRegistry failed to initialize: ${registry.getError() ?? outcome}`,
      );
    }
    await getEquipmentLookupService().initialize();
    initializeUnitValidationRules();
  });

  beforeEach(() => {
    clearAllStores(true);
    localStorage.clear();
  });

  afterEach(() => {
    clearAllStores(true);
    localStorage.clear();
  });

  describe('lamType persistent design input (TestMek.java:191-200)', () => {
    it('preserves lamType and bimodal conversion mass across edit, draft reload, duplication, and library serialization', () => {
      const loader = new UnitLoaderService();
      const loaded = loader.mapToUnitState(
        { ...waspLamJson, lamType: 'Bimodal' },
        true,
        { source: 'canonical', id: 'wasp-lam-wsp-110' },
      );
      const store = createUnitFromFullState(loaded);

      expect(store.getState().lamType).toBe('Bimodal');
      expect(editorWeightFor(store.getState()).weights.conversionWeight).toBe(
        5,
      );
      const initialTotalWeight =
        editorWeightFor(store.getState()).weights.totalStructuralWeight +
        getEquipmentPayloadWeight(store.getState().equipment);
      expect(initialTotalWeight).toBe(35);

      // Edit another field and reload from browser draft storage
      store.getState().setYear(3075);
      const reloaded = reloadFromDraft(store.getState().id);
      expect(reloaded.getState().lamType).toBe('Bimodal');
      expect(reloaded.getState().year).toBe(3075);
      expect(
        editorWeightFor(reloaded.getState()).weights.conversionWeight,
      ).toBe(5);
      expect(
        editorWeightFor(reloaded.getState()).weights.totalStructuralWeight +
          getEquipmentPayloadWeight(reloaded.getState().equipment),
      ).toBe(35);

      const saved = serializeCustomUnitState(reloaded.getState(), {
        id: 'wasp-bimodal-saved',
        chassis: reloaded.getState().chassis,
        variant: reloaded.getState().model,
        era: Era.JIHAD,
      });
      expect(saved.lamType).toBe('Bimodal');

      // Duplicate and reload the duplicate draft as well
      const duplicated = duplicateUnit(reloaded.getState().id)!;
      expect(duplicated.getState().lamType).toBe('Bimodal');
      expect(
        editorWeightFor(duplicated.getState()).weights.conversionWeight,
      ).toBe(5);
      const reloadedDup = reloadFromDraft(duplicated.getState().id);
      expect(reloadedDup.getState().lamType).toBe('Bimodal');
      expect(
        editorWeightFor(reloadedDup.getState()).weights.conversionWeight,
      ).toBe(5);
    });

    it('tracks lamType in editable snapshots, draft fingerprints, and undo/redo (both Standard->Bimodal and absent->Bimodal)', () => {
      const loader = new UnitLoaderService();
      const loaded = loader.mapToUnitState(
        { ...waspLamJson, lamType: undefined },
        true,
      );
      const store = createUnitFromFullState(loaded);
      const history = getUnitEditHistory(store);

      expect(store.getState().lamType).toBeUndefined();
      expect(editorWeightFor(store.getState()).weights.conversionWeight).toBe(
        3,
      );
      const cleanDraftFp = getUnitDraftFingerprint(store.getState());
      const cleanEditFp = getUnitEditFingerprint(store.getState());
      expect(cleanDraftFp).not.toContain('"lamType"');
      expect(cleanEditFp).not.toContain('"lamType"');

      runUnitEditTransaction(store, 'Set LAM subtype', () => {
        store.setState({ lamType: 'Bimodal' });
      });

      expect(store.getState().lamType).toBe('Bimodal');
      expect(getEditableUnitSnapshot(store.getState()).lamType).toBe('Bimodal');
      expect(editorWeightFor(store.getState()).weights.conversionWeight).toBe(
        5,
      );
      expect(history.getState().canUndo).toBe(true);
      expect(store.getState().isModified).toBe(true);
      expect(getUnitDraftFingerprint(store.getState())).not.toBe(cleanDraftFp);

      history.getState().undo();
      expect(store.getState().lamType).toBeUndefined();
      expect(editorWeightFor(store.getState()).weights.conversionWeight).toBe(
        3,
      );
      expect(store.getState().isModified).toBe(false);
      expect(getUnitDraftFingerprint(store.getState())).toBe(cleanDraftFp);

      history.getState().redo();
      expect(store.getState().lamType).toBe('Bimodal');
      expect(editorWeightFor(store.getState()).weights.conversionWeight).toBe(
        5,
      );
      expect(store.getState().isModified).toBe(true);

      // Native canonical Wasp LAM starts with lamType: "Standard"
      const standardStore = createUnitFromFullState(
        loader.mapToUnitState(waspLamJson, true),
      );
      expect(standardStore.getState().lamType).toBe('Standard');
      const stdHistory = getUnitEditHistory(standardStore);
      runUnitEditTransaction(standardStore, 'Upgrade to Bimodal LAM', () => {
        standardStore.setState({ lamType: 'Bimodal' });
      });
      expect(standardStore.getState().lamType).toBe('Bimodal');
      expect(
        editorWeightFor(standardStore.getState()).weights.conversionWeight,
      ).toBe(5);
      stdHistory.getState().undo();
      expect(standardStore.getState().lamType).toBe('Standard');
      expect(
        editorWeightFor(standardStore.getState()).weights.conversionWeight,
      ).toBe(3);
      expect(standardStore.getState().isModified).toBe(false);
    });

    it('keeps absent optional fields omitted in fingerprints and restores optional armActuators via undo', () => {
      const store = createAndRegisterUnit({
        name: 'Biped Test',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      store.getState().markModified(false);
      const cleanFp = getUnitDraftFingerprint(store.getState());
      expect(cleanFp).not.toContain('"lamType"');
      expect(cleanFp).not.toContain('"originalBuildYear"');
      expect(cleanFp).not.toContain('"failedEquipment"');
      expect(cleanFp).not.toContain('"armActuators"');

      runUnitEditTransaction(store, 'Remove hand actuator', () => {
        store.setState({
          armActuators: {
            [MechLocation.LEFT_ARM]: { lowerArm: true, hand: false },
          },
        });
      });
      expect(store.getState().armActuators?.[MechLocation.LEFT_ARM]?.hand).toBe(
        false,
      );

      getUnitEditHistory(store).getState().undo();
      expect(store.getState().armActuators).toBeUndefined();
      expect(getUnitDraftFingerprint(store.getState())).toBe(cleanFp);
      expect(store.getState().isModified).toBe(false);
    });
  });

  describe('originalBuildYear persistent design input (MtfFile.java:335-341; TestEntity.java:1612-1622)', () => {
    it('preserves originalBuildYear and VAL-BM-011 dual-year validation through edit, undo/redo, duplication, and draft reload', () => {
      const loader = new UnitLoaderService();
      // Light Fusion Engine (intro 3062) on a year-2750 mech is valid ONLY when
      // originalBuildYear: 3062 survives into VAL-BM-011 (TestEntity.java:1612-1622).
      const loaded = loader.mapToUnitState(
        {
          ...atlasJson,
          year: 2750,
          mtfSource: { originalBuildYear: 3062 },
        },
        true,
        { source: 'canonical', id: 'atlas-as7-d' },
      );
      const store = createUnitFromFullState(loaded);
      store.getState().setEngineType(EngineType.LIGHT);

      expect(store.getState().originalBuildYear).toBe(3062);
      expect(
        resolveValidationYears(
          store.getState().year,
          store.getState().originalBuildYear,
        ),
      ).toEqual([2750, 3062]);

      const beforeReload = validateMech(store.getState());
      const bm011Before = beforeReload.result.results.find(
        (r) => r.ruleId === 'VAL-BM-011',
      );
      expect(bm011Before?.warnings).toEqual([]);

      // Edit year, undo, redo — originalBuildYear must remain intact
      const history = getUnitEditHistory(store);
      store.getState().setYear(2800);
      expect(store.getState().originalBuildYear).toBe(3062);
      history.getState().undo();
      expect(store.getState().year).toBe(2750);
      expect(store.getState().originalBuildYear).toBe(3062);

      // Cold draft reload preserves originalBuildYear and VAL-BM-011 pass
      const reloaded = reloadFromDraft(store.getState().id);
      expect(reloaded.getState().originalBuildYear).toBe(3062);
      const afterReload = validateMech(reloaded.getState());
      expect(afterReload.projected.originalBuildYear).toBe(3062);
      expect(
        afterReload.result.results.find((r) => r.ruleId === 'VAL-BM-011')
          ?.warnings,
      ).toEqual([]);

      // Dropping originalBuildYear proves VAL-BM-011 genuinely depends on it
      const withoutBuildYear = validateMech({
        ...reloaded.getState(),
        originalBuildYear: undefined,
      });
      expect(
        withoutBuildYear.result.results.find((r) => r.ruleId === 'VAL-BM-011')
          ?.warnings,
      ).not.toEqual([]);

      // Duplicate + reload of duplicate also retains originalBuildYear
      const duplicated = duplicateUnit(reloaded.getState().id)!;
      const reloadedDup = reloadFromDraft(duplicated.getState().id);
      expect(reloadedDup.getState().originalBuildYear).toBe(3062);
      expect(
        validateMech(reloadedDup.getState()).result.results.find(
          (r) => r.ruleId === 'VAL-BM-011',
        )?.warnings,
      ).toEqual([]);
    });
  });

  describe('failedEquipment loader facts vs ignored entries and transient diagnostics (MtfFile.java:1189-1241; UnitVerifierOptions.xml:43-45)', () => {
    it('preserves genuine failedEquipment across edit, undo/redo, draft reload, and duplication without polluting edit fingerprints', () => {
      const loader = new UnitLoaderService();
      const loaded = loader.mapToUnitState(
        {
          ...atlasJson,
          criticalSlots: {
            ...atlasJson.criticalSlots,
            'Left Torso': [
              ...(atlasJson.criticalSlots?.['Left Torso'] ?? []).slice(0, 10),
              'ISUnknownPrototypeLaser',
              null,
            ],
            Head: [
              ...(atlasJson.criticalSlots?.Head ?? []).slice(0, 5),
              'Command Console',
            ],
          },
        },
        true,
        { source: 'canonical', id: 'atlas-as7-d' },
      );

      const store = createUnitFromFullState({
        ...loaded,
        unrecoveredCriticalSlots: [
          {
            location: MechLocation.LEFT_TORSO,
            slot: 10,
            text: 'ISUnknownPrototypeLaser',
          },
        ],
      });
      expect(store.getState().failedEquipment).toEqual([
        'ISUnknownPrototypeLaser',
        'Command Console',
      ]);
      expect(store.getState().unrecoveredCriticalSlots).toEqual([
        {
          location: MechLocation.LEFT_TORSO,
          slot: 10,
          text: 'ISUnknownPrototypeLaser',
        },
      ]);

      // Edit/draft fingerprints exclude loader-owned diagnostics
      expect(getUnitEditFingerprint(store.getState())).not.toContain(
        'ISUnknownPrototypeLaser',
      );
      expect(getUnitDraftFingerprint(store.getState())).not.toContain(
        'ISUnknownPrototypeLaser',
      );

      // VAL-UNIV-016 fails ONLY on genuine unrecognized item, ignoring Command Console
      const initialVal = validateMech(store.getState());
      const initialUniv16 = initialVal.result.results.find(
        (r) => r.ruleId === 'VAL-UNIV-016',
      );
      expect(initialUniv16?.passed).toBe(false);
      expect(initialUniv16?.errors.map((e) => e.message)).toEqual([
        'Equipment that Failed to Load: ISUnknownPrototypeLaser',
      ]);

      // Edits + undo/redo keep failedEquipment and unrecoveredCriticalSlots intact
      const history = getUnitEditHistory(store);
      store.getState().setYear(3050);
      store.getState().setHeatSinkCount(21);
      history.getState().undo();
      history.getState().redo();
      expect(store.getState().failedEquipment).toEqual([
        'ISUnknownPrototypeLaser',
        'Command Console',
      ]);
      expect(store.getState().unrecoveredCriticalSlots).toEqual([
        {
          location: MechLocation.LEFT_TORSO,
          slot: 10,
          text: 'ISUnknownPrototypeLaser',
        },
      ]);

      // Cold browser draft reload preserves genuine failedEquipment and VAL-UNIV-016 error
      const reloaded = reloadFromDraft(store.getState().id);
      expect(reloaded.getState().failedEquipment).toEqual([
        'ISUnknownPrototypeLaser',
        'Command Console',
      ]);
      expect(reloaded.getState().unrecoveredCriticalSlots).toEqual([
        {
          location: MechLocation.LEFT_TORSO,
          slot: 10,
          text: 'ISUnknownPrototypeLaser',
        },
      ]);
      const reloadedUniv16 = validateMech(
        reloaded.getState(),
      ).result.results.find((r) => r.ruleId === 'VAL-UNIV-016');
      expect(reloadedUniv16?.passed).toBe(false);
      expect(reloadedUniv16?.errors.map((e) => e.message)).toEqual([
        'Equipment that Failed to Load: ISUnknownPrototypeLaser',
      ]);

      // Duplication + reload preserves failedEquipment while dropping library receipts/provenance
      recordUnitLibrarySave(
        reloaded,
        { id: 'lib-atlas-failed', version: 1 },
        reloaded.getState(),
      );
      const duplicated = duplicateUnit(reloaded.getState().id)!;
      expect(duplicated.getState().librarySave).toBeUndefined();
      expect(duplicated.getState().sourceDefinition).toBeUndefined();
      expect(duplicated.getState().failedEquipment).toEqual([
        'ISUnknownPrototypeLaser',
        'Command Console',
      ]);
      const reloadedDup = reloadFromDraft(duplicated.getState().id);
      expect(reloadedDup.getState().failedEquipment).toEqual([
        'ISUnknownPrototypeLaser',
        'Command Console',
      ]);
      expect(
        validateMech(reloadedDup.getState()).result.results.find(
          (r) => r.ruleId === 'VAL-UNIV-016',
        )?.passed,
      ).toBe(false);

      // Library serialization does NOT emit transient/import failedEquipment or unrecoveredCriticalSlots
      const savedDoc = serializeCustomUnitState(reloaded.getState(), {
        id: 'atlas-saved-doc',
        chassis: reloaded.getState().chassis,
        variant: reloaded.getState().model,
        era: Era.CLAN_INVASION,
      });
      expect('failedEquipment' in savedDoc).toBe(false);
      expect('unrecoveredCriticalSlots' in savedDoc).toBe(false);
      expect(getUnitLibraryFingerprint(reloaded.getState())).not.toContain(
        'ISUnknownPrototypeLaser',
      );
    });

    it('keeps MegaMek ignored failedEquipment entries passing VAL-UNIV-016 after draft reload and omits empty arrays from storage', () => {
      const loader = new UnitLoaderService();
      const loaded = loader.mapToUnitState(
        {
          ...atlasJson,
          criticalSlots: {
            ...atlasJson.criticalSlots,
            Head: [
              ...(atlasJson.criticalSlots?.Head ?? []).slice(0, 5),
              'Command Console',
            ],
          },
        },
        true,
      );
      const store = createUnitFromFullState(loaded);
      expect(store.getState().failedEquipment).toEqual(['Command Console']);

      const reloaded = reloadFromDraft(store.getState().id);
      expect(reloaded.getState().failedEquipment).toEqual(['Command Console']);
      expect(
        validateMech(reloaded.getState()).result.results.find(
          (r) => r.ruleId === 'VAL-UNIV-016',
        )?.passed,
      ).toBe(true);

      // Clean unit with no failedEquipment writes no failedEquipment key to storage
      const clean = createAndRegisterUnit({
        name: 'Clean Mech',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      });
      clean.setState({ failedEquipment: [] });
      const rawDraft = JSON.parse(
        localStorage.getItem(`megamek-unit-${clean.getState().id}`)!,
      );
      expect(Object.hasOwn(rawDraft.state, 'failedEquipment')).toBe(false);
      const reloadedClean = reloadFromDraft(clean.getState().id);
      expect(reloadedClean.getState().failedEquipment).toBeUndefined();
    });
  });
});
