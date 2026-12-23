/**
 * Aerospace state seams: definition mapping, duplication, custom save/reload,
 * and live construction-mass verification across original, edited, duplicated,
 * and reopened records (including FixedWingSupport, Mixed-tech fighters,
 * Primitive fighters, ConventionalFighter VSTOL, Omni fighters, and SmallCraft).
 *
 * Pinned MegaMek authority (`config/reference-policy/derivation.json` goalPins,
 * commit `48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `BLKAeroSpaceFighterFile.java:96-98,133-165`
 * - `BLKConvFighterFile.java:118-122,165-167`
 * - `BLKFixedWingSupportFile.java:87,104-108,132-147,170-172`
 * - `BLKSmallCraftFile.java:68-70,102-108,147-163,195`
 * - `BLKFile.java:527-529,660-661,858-878,1308-1314,1547-1580`
 * - `Entity.java:17850-17875,17917-17929`; `Aero.java:437-439,2513-2515`
 * - `ArmorType.java:565-664,783-784`; `TestSmallCraft.java:430`
 */

import fs from 'node:fs';
import path from 'node:path';

import type { AerospaceState } from '@/unit-editor/aerospaceState';

import aerospaceFixtures from '@/services/units/handlers/__tests__/fixtures/aerospace-capital-validity.json';
import fixedWingFixtures from '@/services/units/handlers/__tests__/fixtures/fixed-wing-support.json';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  clearAllAerospaceStores,
  createAerospaceFromFullState,
  duplicateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { Era } from '@/types/temporal/Era';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  AerospaceSubType,
} from '@/types/unit/AerospaceInterfaces';
import { makeSmallCraftCrew } from '@/utils/construction/aerospace/crewCalculations';
import {
  computeAerospaceEditorMass,
  type AerospaceEditorSourceOnlyFacts,
} from '@/utils/construction/aerospace/editorMass';
import { resolveAerospaceSourceArmor } from '@/utils/construction/aerospace/sourceArmor';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';
import { aerospaceSupportSaveFields } from '@/utils/serialization/CustomUnitSerializer.aerospace';
import { ARMOR_TYPE } from '@/utils/serialization/CustomUnitSerializer.tags';

function loadCatalogDefinition(fileName: string): AerospaceDefinition {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/aerospace', fileName),
      'utf8',
    ),
  );
  const parsed = UnitContract.parse(raw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace definition for ${fileName}`);
  }
  return parsed;
}

async function importBlkAerospace(
  rows: readonly {
    readonly path: string;
    readonly content?: string;
    readonly blk?: string;
  }[],
  suffix: string,
): Promise<AerospaceDefinition> {
  const row = rows.find((entry) => entry.path.endsWith(suffix));
  const text = row?.content ?? row?.blk;
  if (!text) throw new Error(`Missing pinned BLK fixture: ${suffix}`);
  const imported = await importBLKDefinition(text);
  if (!imported.success) {
    throw new Error(`BLK import failed: ${imported.error.message}`);
  }
  if (!isDefinitionForFamily('aerospace', imported.data.definition)) {
    throw new Error(`Expected aerospace definition for ${suffix}`);
  }
  return imported.data.definition;
}

/**
 * Derive editor-mass source facts strictly from the typed AerospaceState itself
 * (no external side-channel or original-definition snapshot).
 */
function stateMassOptions(state: AerospaceState): {
  readonly sourceOnly: AerospaceEditorSourceOnlyFacts;
} {
  return {
    sourceOnly: {
      ...(state.armorTechRating !== undefined
        ? { armorTechRating: state.armorTechRating }
        : {}),
      ...(state.baseChassisFireConWeight !== undefined
        ? { baseChassisFireConWeight: state.baseChassisFireConWeight }
        : {}),
      ...(state.transporters !== undefined
        ? { transporters: state.transporters }
        : {}),
      ...(state.lifeBoats !== undefined ? { lifeBoat: state.lifeBoats } : {}),
      ...(state.escapePods !== undefined
        ? { escapePod: state.escapePods }
        : {}),
      ...(state.originalBuildYear !== undefined
        ? { originalBuildYear: state.originalBuildYear }
        : {}),
      ...(state.designType !== undefined
        ? { designType: state.designType }
        : {}),
      ...(state.vstol !== undefined ? { vstol: state.vstol } : {}),
    },
  };
}

function saveAndReopen(
  state: AerospaceState,
  id: string,
): {
  readonly saved: ReturnType<typeof serializeCustomAerospaceState>;
  readonly reopened: AerospaceState;
} {
  const saved = serializeCustomAerospaceState(state, {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
  const jsonRoundTrip = JSON.parse(JSON.stringify(saved));
  const parsed = UnitContract.parse(jsonRoundTrip);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(`Expected aerospace contract after save for ${id}`);
  }
  return {
    saved,
    reopened: mapAerospaceDefinitionToState(parsed),
  };
}

function saveAndReopenPortable(
  state: AerospaceState,
  id: string,
): {
  readonly saved: ReturnType<typeof serializeCustomAerospaceState>;
  readonly reopened: AerospaceState;
} {
  const saved = serializeCustomAerospaceState(state, {
    id,
    chassis: state.chassis,
    variant: state.model,
    era: Era.DARK_AGE,
  });
  const { aerospaceEditor: _stripped, ...portableRaw } = JSON.parse(
    JSON.stringify(saved),
  );
  const parsed = UnitContract.parse(portableRaw);
  if (!isDefinitionForFamily('aerospace', parsed)) {
    throw new Error(
      `Expected aerospace contract after portable save for ${id}`,
    );
  }
  return {
    saved,
    reopened: mapAerospaceDefinitionToState(parsed),
  };
}

function makeMediumLaser(): IEquipmentItem {
  return {
    id: 'medium-laser',
    name: 'Medium Laser',
    category: EquipmentCategory.ENERGY_WEAPON,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    weight: 1,
    criticalSlots: 1,
    costCBills: 40000,
    battleValue: 46,
    heat: 3,
    introductionYear: 2470,
  };
}

describe('aerospace state seams: mapper, duplicate, custom save/reload, and mass parity', () => {
  beforeEach(() => {
    clearAllAerospaceStores();
    localStorage.clear();
  });

  afterEach(() => {
    clearAllAerospaceStores();
  });

  describe('FixedWingSupport ratings, fire control, transporters, edits, and mass parity', () => {
    it('populates King Karnov KC-6 armorTechRating/transporters/BAR mass and retains edited values across duplicate and save/reload', async () => {
      const def = await importBlkAerospace(
        fixedWingFixtures.rows,
        'King Karnov Transport KC-6.blk',
      );
      const original = mapAerospaceDefinitionToState(def);

      // BLKFixedWingSupportFile.java:132-147; ArmorType.java BAR 7 tech D (3) = 0.045 t/pt -> 133*0.045=5.985 -> 6.0t
      expect(original).toMatchObject({
        isFixedWingSupport: true,
        barRating: 7,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
        armorTonnage: 6,
        engineRating: 500,
        transporters: ['cargobay:59.5:1:1::-1:0'],
      });

      const origMass = computeAerospaceEditorMass(
        original,
        stateMassOptions(original),
      );
      expect(origMass.available).toBe(true);
      if (!origMass.available) return;
      expect(origMass.terms.getWeightArmor).toBe(6);
      expect(origMass.terms.getWeightCarryingSpace).toBe(59.5);
      expect(origMass.used).toBe(200);
      expect(origMass.remaining).toBe(0);

      // Edit armorTechRating D(3) -> E(4) (BAR 7 E = 0.04 t/pt -> 133*0.04=5.32 -> 5.5t),
      // add Nose armor +10 pts (143*0.04=5.72 -> 6.0t), add Medium Laser on ICE FWS
      // (+1t weapon + 3t heat sinks + 0.5t ICE power amplifier = +4.5t).
      const store = createAerospaceFromFullState(original);
      store.getState().setSupportRating('armorTechRating', 4);
      store.getState().setArcArmor(AerospaceLocation.NOSE, 44);
      store.getState().addEquipment(makeMediumLaser(), AerospaceLocation.NOSE);
      const edited = store.getState();

      const editedMass = computeAerospaceEditorMass(
        edited,
        stateMassOptions(edited),
      );
      expect(editedMass.available).toBe(true);
      if (!editedMass.available) return;
      expect(editedMass.terms.getWeightArmor).toBe(6);
      expect(editedMass.terms.getWeightWeapon).toBe(1);
      expect(editedMass.terms.getWeightHeatSinks).toBe(3);
      expect(editedMass.terms.getWeightPowerAmp).toBe(0.5);
      expect(editedMass.used).toBe(204.5);
      expect(editedMass.remaining).toBe(-4.5);

      // Duplicate must retain all edited FWS fields, transporters, and equipment without aliasing
      const dupStore = duplicateAerospace(edited.id, 'King Karnov Custom Copy');
      expect(dupStore).not.toBeNull();
      const dup = dupStore!.getState();
      expect(dup).toMatchObject({
        isFixedWingSupport: true,
        barRating: 7,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 4,
        engineType: EngineType.ICE,
        aerospaceEngineType: AerospaceEngineType.ICE,
        engineRating: 500,
        transporters: ['cargobay:59.5:1:1::-1:0'],
      });
      expect(dup.equipment).toHaveLength(edited.equipment.length);
      expect(dup.transporters).not.toBe(edited.transporters);
      const dupMass = computeAerospaceEditorMass(dup, stateMassOptions(dup));
      expect(dupMass.available).toBe(true);
      if (!dupMass.available) return;
      expect(dupMass.used).toBe(editedMass.used);
      expect(dupMass.terms.getWeightArmor).toBe(
        editedMass.terms.getWeightArmor,
      );
      expect(dupMass.terms.getWeightWeapon).toBe(
        editedMass.terms.getWeightWeapon,
      );

      // Save and reopen must retain edited values without substituting original snapshot
      const { saved, reopened } = saveAndReopen(edited, 'custom-kc6-edited');
      expect(saved).toMatchObject({
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 4,
        transporters: ['cargobay:59.5:1:1::-1:0'],
      });
      expect(reopened).toMatchObject({
        isFixedWingSupport: true,
        barRating: 7,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 4,
        transporters: ['cargobay:59.5:1:1::-1:0'],
      });
      expect(reopened.armorAllocation[AerospaceLocation.NOSE]).toBe(44);
      expect(reopened.equipment).toHaveLength(edited.equipment.length);

      const reopenedMass = computeAerospaceEditorMass(
        reopened,
        stateMassOptions(reopened),
      );
      expect(reopenedMass.available).toBe(true);
      if (!reopenedMass.available) return;
      expect(reopenedMass.used).toBe(editedMass.used);
      expect(reopenedMass.remaining).toBe(editedMass.remaining);
      expect(reopenedMass.terms.getWeightArmor).toBe(
        editedMass.terms.getWeightArmor,
      );
      expect(reopenedMass.terms.getWeightWeapon).toBe(
        editedMass.terms.getWeightWeapon,
      );
      expect(reopenedMass.terms.getWeightCarryingSpace).toBe(59.5);
    });

    it('populates Zugvogel Omni FWS baseChassisFireConWeight and retains edits/clearing across duplicate and save/reload', async () => {
      const def = await importBlkAerospace(
        fixedWingFixtures.rows,
        'Zugvogel Omni Support Aircraft Prime.blk',
      );
      const original = mapAerospaceDefinitionToState(def);
      expect(original).toMatchObject({
        isFixedWingSupport: true,
        isOmni: true,
        barRating: 10,
        structuralTechRating: 4,
        engineTechRating: 4,
        armorTechRating: 4,
        baseChassisFireConWeight: 5.5,
        transporters: ['cargobay:23.5:1:1::-1:0:omni'],
      });

      const store = createAerospaceFromFullState(original);
      store.getState().setBaseChassisFireConWeight(3.5);
      const edited = store.getState();

      const dup = duplicateAerospace(edited.id)!.getState();
      expect(dup.isOmni).toBe(true);
      expect(dup.baseChassisFireConWeight).toBe(3.5);
      expect(dup.armorTechRating).toBe(4);
      expect(dup.transporters).toEqual(['cargobay:23.5:1:1::-1:0:omni']);

      const { saved, reopened } = saveAndReopen(edited, 'custom-zugvogel-fc');
      expect(saved.baseChassisFireConWeight).toBe(3.5);
      expect(reopened.baseChassisFireConWeight).toBe(3.5);
      expect(reopened.armorTechRating).toBe(4);
      expect(reopened.transporters).toEqual(['cargobay:23.5:1:1::-1:0:omni']);

      // Clearing isOmni clears baseChassisFireConWeight; save/reopen must not resurrect 5.5
      store.getState().setIsOmni(false);
      const nonOmni = store.getState();
      const { saved: savedNonOmni, reopened: reopenedNonOmni } = saveAndReopen(
        nonOmni,
        'custom-zugvogel-non-omni',
      );
      expect(savedNonOmni.baseChassisFireConWeight).toBeUndefined();
      expect(reopenedNonOmni.isOmni).toBe(false);
      expect(reopenedNonOmni.baseChassisFireConWeight).toBeUndefined();
    });

    it('guards legacy catalog FWS with absent ratings and applies Entity fallback only on canonical definitions', () => {
      const {
        structuralTechRating,
        engineTechRating,
        armorTechRating,
        ...legacyCatalog
      } = loadCatalogDefinition('King Karnov Transport KC-6.json');
      expect([structuralTechRating, engineTechRating, armorTechRating]).toEqual(
        [3, 3, 3],
      );
      const legacyState = mapAerospaceDefinitionToState(legacyCatalog);
      expect(legacyState.structuralTechRating).toBeUndefined();
      expect(legacyState.engineTechRating).toBeUndefined();
      expect(legacyState.armorTechRating).toBeUndefined();
      expect(legacyState.barRating).toBe(7);
      expect(legacyState.transporters).toEqual(['cargobay:59.5:1:1::-1:0']);
      expect(legacyState.engineRating).toBe(500);

      // Canonical FWS declaring only structuralTechRating inherits armor/engine ratings per Entity.java:17850-17875
      const partialCanonical: AerospaceDefinition = {
        ...legacyCatalog,
        structuralTechRating: 3,
      };
      const canonicalState = mapAerospaceDefinitionToState(partialCanonical);
      expect(canonicalState.structuralTechRating).toBe(3);
      expect(canonicalState.engineTechRating).toBe(3);
      expect(canonicalState.armorTechRating).toBe(3);

      // If a user clears armorTechRating on an edited save, reopening must preserve undefined (no re-fallback)
      const store = createAerospaceStore(canonicalState);
      store.getState().setSupportRating('armorTechRating', undefined);
      const { saved, reopened } = saveAndReopen(
        store.getState(),
        'custom-fws-cleared-armor-rating',
      );
      expect(saved.armorTechRating).toBeUndefined();
      expect(reopened.structuralTechRating).toBe(3);
      expect(reopened.armorTechRating).toBeUndefined();
    });
  });

  describe('Source armor type/tech where typed across ASF, Mixed-tech, Primitive, and Patchwork', () => {
    it('maps IS Ferro-Aluminum (Ahab AHB-443b) to typed FERRO_FIBROUS_IS with exact 90.0t live mass without sourceOnly, and tracks armor/payload edits', () => {
      const def = loadCatalogDefinition('Ahab AHB-443b.json');
      const original = mapAerospaceDefinitionToState(def);

      // ArmorType.java:565-566: IS Ferro-Aluminum = 16 * 1.12 = 17.92 pts/t -> 277 / 17.92 = 15.5t
      expect(original.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
      expect(original.armorTonnage).toBe(15.5);

      const origMass = computeAerospaceEditorMass(original);
      expect(origMass.available).toBe(true);
      if (!origMass.available) return;
      expect(origMass.terms.getWeightArmor).toBe(15.5);
      expect(origMass.used).toBe(90);
      expect(origMass.remaining).toBe(0);

      // Edit armor to Heavy Ferro (19.84 pts/t -> 14.0t allocated, -1.5t) and add Medium Laser (+1.0t).
      // ASStructureTab.java:481-484 & TestAero.java:1108 preserve paid armorTonnage (15.5t -> 91.0t used)
      // while independent allocatedWeight drops to 14.0t; trimming paid armorTonnage to 14.0t yields 89.5t.
      const store = createAerospaceFromFullState(original);
      store.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);
      store.getState().addEquipment(makeMediumLaser(), AerospaceLocation.NOSE);
      const editedBeforeTrim = store.getState();

      const editedBeforeTrimMass = computeAerospaceEditorMass(editedBeforeTrim);
      expect(editedBeforeTrimMass.available).toBe(true);
      if (!editedBeforeTrimMass.available) return;
      expect(editedBeforeTrimMass.terms.getWeightArmor).toBe(15.5);
      expect(editedBeforeTrimMass.used).toBe(91);
      expect(editedBeforeTrimMass.remaining).toBe(-1);
      const editedBeforeTrimArmor = resolveAerospaceSourceArmor(
        editedBeforeTrimMass.document,
      );
      expect(editedBeforeTrimArmor.supported).toBe(true);
      if (!editedBeforeTrimArmor.supported) return;
      expect(editedBeforeTrimArmor.weight).toBe(15.5);
      expect(editedBeforeTrimArmor.allocatedWeight).toBe(14);
      expect(
        aerospaceSupportSaveFields(
          editedBeforeTrim,
          ARMOR_TYPE[editedBeforeTrim.armorType],
        ).armor.paidTonnage,
      ).toBe(15.5);

      const { saved: savedDivergent, reopened: reopenedDivergentPortable } =
        saveAndReopenPortable(editedBeforeTrim, 'custom-ahab-443b-divergent');
      expect(savedDivergent.armor?.paidTonnage).toBe(15.5);
      expect(reopenedDivergentPortable.armorTonnage).toBe(15.5);
      const reopenedDivergentMass = computeAerospaceEditorMass(
        reopenedDivergentPortable,
      );
      expect(reopenedDivergentMass.available).toBe(true);
      if (!reopenedDivergentMass.available) return;
      expect(reopenedDivergentMass.terms.getWeightArmor).toBe(15.5);
      const reopenedDivergentArmor = resolveAerospaceSourceArmor(
        reopenedDivergentMass.document,
      );
      expect(reopenedDivergentArmor.supported).toBe(true);
      if (!reopenedDivergentArmor.supported) return;
      expect(reopenedDivergentArmor.allocatedWeight).toBe(14);

      store.getState().setArmorTonnage(14);
      const edited = store.getState();

      const editedMass = computeAerospaceEditorMass(edited);
      expect(editedMass.available).toBe(true);
      if (!editedMass.available) return;
      expect(editedMass.terms.getWeightArmor).toBe(14);
      expect(editedMass.used).toBe(89.5);
      expect(editedMass.remaining).toBe(0.5);

      const dup = duplicateAerospace(edited.id)!.getState();
      expect(dup.armorType).toBe(ArmorTypeEnum.HEAVY_FERRO);
      expect(dup.armorTonnage).toBe(14);
      expect(dup.equipment).toHaveLength(edited.equipment.length);

      const { saved, reopened } = saveAndReopen(
        edited,
        'custom-ahab-443b-edited',
      );
      expect(Object.hasOwn(saved.armor ?? {}, 'paidTonnage')).toBe(false);
      expect(reopened.armorType).toBe(ArmorTypeEnum.HEAVY_FERRO);
      expect(reopened.armorTonnage).toBe(14);
      expect(reopened.equipment).toHaveLength(edited.equipment.length);

      const reopenedMass = computeAerospaceEditorMass(reopened);
      expect(reopenedMass.available).toBe(true);
      if (!reopenedMass.available) return;
      expect(reopenedMass.terms.getWeightArmor).toBe(14);
      expect(reopenedMass.used).toBe(89.5);
      expect(reopenedMass.remaining).toBe(0.5);
    });

    it('resolves Mixed-tech armor and engine sides (Goth D, Ironsides CX-19, Kublai E, Shikra) and retains edited Mixed armor side across reopen', () => {
      const gothOrig = mapAerospaceDefinitionToState(
        loadCatalogDefinition('Goth D.json'),
      );
      expect(gothOrig.techBaseMode).toBe(TechBaseMode.MIXED);
      expect(gothOrig.chassisTechBase).toBe(TechBase.CLAN);
      expect(gothOrig.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_CLAN);
      // 230 pts / 19.2 = 11.979 -> 12.0t
      expect(gothOrig.armorTonnage).toBe(12);

      const ironsidesOrig = mapAerospaceDefinitionToState(
        loadCatalogDefinition('Ironsides CX-19.json'),
      );
      expect(ironsidesOrig.techBaseMode).toBe(TechBaseMode.MIXED);
      expect(ironsidesOrig.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);

      const kublaiOrig = mapAerospaceDefinitionToState(
        loadCatalogDefinition('Kublai E.json'),
      );
      expect(kublaiOrig.techBaseMode).toBe(TechBaseMode.MIXED);
      expect(kublaiOrig.engineType).toBe(EngineType.XL_CLAN);
      expect(kublaiOrig.aerospaceEngineType).toBe(AerospaceEngineType.XL);
      // BLKFile.java:1950-1958 and ArmorType.java:887-917 (48fcb2f64).
      expect(kublaiOrig.armorType).toBe(ArmorTypeEnum.REFLECTIVE_CLAN);

      const shikraOrig = mapAerospaceDefinitionToState(
        loadCatalogDefinition('Shikra SKR-4M.json'),
      );
      expect(shikraOrig.armorType).toBe(ArmorTypeEnum.HEAVY_FERRO);

      // Edit Goth D (Clan chassis) armor from Clan Ferro to IS Ferro -> must NOT revert to Clan on reopen.
      // ASStructureTab.java:481-484 & TestAero.java:1108 preserve paid armorTonnage (12.0t, 215 avail pts)
      // while independent allocatedWeight rises to 13.0t (230 pts / 17.92 = 12.835 -> 13.0t).
      const gothStore = createAerospaceFromFullState(gothOrig);
      gothStore.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
      const gothBeforeBudgetAdjust = gothStore.getState();

      const gothBeforeBudgetMass = computeAerospaceEditorMass(
        gothBeforeBudgetAdjust,
      );
      expect(gothBeforeBudgetMass.available).toBe(true);
      if (!gothBeforeBudgetMass.available) return;
      expect(gothBeforeBudgetMass.terms.getWeightArmor).toBe(12);
      const gothBeforeBudgetArmor = resolveAerospaceSourceArmor(
        gothBeforeBudgetMass.document,
      );
      expect(gothBeforeBudgetArmor.supported).toBe(true);
      if (!gothBeforeBudgetArmor.supported) return;
      expect(gothBeforeBudgetArmor.weight).toBe(12);
      expect(gothBeforeBudgetArmor.allocatedWeight).toBe(13);
      expect(gothBeforeBudgetArmor.limits.availablePoints).toBe(215);
      expect(
        aerospaceSupportSaveFields(
          gothBeforeBudgetAdjust,
          ARMOR_TYPE[gothBeforeBudgetAdjust.armorType],
        ).armor.paidTonnage,
      ).toBe(12);

      const {
        saved: gothSavedDivergent,
        reopened: gothReopenedDivergentPortable,
      } = saveAndReopenPortable(
        gothBeforeBudgetAdjust,
        'custom-goth-d-divergent',
      );
      expect(gothSavedDivergent.armor?.paidTonnage).toBe(12);
      expect(gothReopenedDivergentPortable.armorTonnage).toBe(12);
      const gothReopenedDivergentMass = computeAerospaceEditorMass(
        gothReopenedDivergentPortable,
      );
      expect(gothReopenedDivergentMass.available).toBe(true);
      if (!gothReopenedDivergentMass.available) return;
      expect(gothReopenedDivergentMass.terms.getWeightArmor).toBe(12);
      const gothReopenedDivergentArmor = resolveAerospaceSourceArmor(
        gothReopenedDivergentMass.document,
      );
      expect(gothReopenedDivergentArmor.supported).toBe(true);
      if (!gothReopenedDivergentArmor.supported) return;
      expect(gothReopenedDivergentArmor.allocatedWeight).toBe(13);

      // Adjust paid budget to 13.0t to cover all 230 IS Ferro points across save/reopen
      gothStore.getState().setArmorTonnage(13);
      const gothEdited = gothStore.getState();
      const gothEditedMass = computeAerospaceEditorMass(gothEdited);
      expect(gothEditedMass.available).toBe(true);
      if (!gothEditedMass.available) return;
      expect(gothEditedMass.terms.getWeightArmor).toBe(13);

      const { saved, reopened } = saveAndReopen(
        gothEdited,
        'custom-goth-d-is-armor',
      );
      expect(Object.hasOwn(saved.armor ?? {}, 'paidTonnage')).toBe(false);
      expect(saved.componentTechBases).toEqual({
        chassis: 'CLAN',
        armor: 'INNER_SPHERE',
      });
      expect(reopened.techBaseMode).toBe(TechBaseMode.MIXED);
      expect(reopened.chassisTechBase).toBe(TechBase.CLAN);
      expect(reopened.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
      expect(reopened.armorTonnage).toBe(13);
      const reopenedMass = computeAerospaceEditorMass(reopened);
      expect(reopenedMass.available).toBe(true);
      if (!reopenedMass.available) return;
      expect(reopenedMass.terms.getWeightArmor).toBe(13);
    });

    it('maps Primitive ASF armor and 1.2x ceil-5 engine rating (Centurion CNT-1A) and retains Patchwork armorTypeByArc across duplicate', () => {
      // Centurion CNT-1A: 30t, 8T, PRIMITIVE cockpit & armor (96 pts)
      const centurionOrig = mapAerospaceDefinitionToState(
        loadCatalogDefinition('Centurion CNT-1A.json'),
      );
      // BLKAeroSpaceFighterFile.java:133-141: (8-2)*30 = 180 -> round(216) -> ceil5 = 220
      expect(centurionOrig.cockpitType).toBe(AerospaceCockpitType.PRIMITIVE);
      expect(centurionOrig.engineRating).toBe(220);
      // ArmorType.java:783-784: 96 / 10.72 = 8.955 -> 9.0t
      expect(centurionOrig.armorType).toBe(ArmorTypeEnum.PRIMITIVE);
      expect(centurionOrig.armorTonnage).toBe(9);

      const origMass = computeAerospaceEditorMass(centurionOrig);
      expect(origMass.available).toBe(true);
      if (!origMass.available) return;
      expect(origMass.terms.getWeightArmor).toBe(9);

      const { reopened } = saveAndReopen(
        centurionOrig,
        'custom-centurion-cnt1a',
      );
      expect(reopened.armorType).toBe(ArmorTypeEnum.PRIMITIVE);
      expect(reopened.cockpitType).toBe(AerospaceCockpitType.PRIMITIVE);
      expect(reopened.engineRating).toBe(220);

      // Patchwork ASF Nanook retains armorTypeByArc and XXL engine across duplicate
      const nanookOrig = mapAerospaceDefinitionToState(
        loadCatalogDefinition("Sangihe Shrike-Thrush 'Nanook'.json"),
      );
      const nanookStore = createAerospaceFromFullState(nanookOrig);
      const nanookDup = duplicateAerospace(nanookOrig.id)!.getState();
      expect(nanookDup.armorTypeByArc).toEqual(nanookOrig.armorTypeByArc);
      expect(nanookDup.armorTypeByArc).not.toBe(nanookOrig.armorTypeByArc);
      expect(nanookDup.engineType).toBe(EngineType.XXL);
      expect(nanookDup.aerospaceEngineType).toBe(AerospaceEngineType.FUSION);

      // Clearing patchwork via setArmorType removes armorTypeByArc across save/reload
      nanookStore.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_CLAN);
      const { reopened: nanookUniform } = saveAndReopen(
        nanookStore.getState(),
        'custom-nanook-uniform',
      );
      expect(nanookUniform.armorTypeByArc).toBeUndefined();
      expect(nanookUniform.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_CLAN);
    });
  });

  describe('SmallCraft raw transporters, lifeBoats, escapePods, originalBuildYear, designType', () => {
    it('populates and retains SmallCraft facts through duplicate and save/reload, and strips stale quarters when crew is edited', () => {
      const baseDef = loadCatalogDefinition("'Astrolux' Staryacht LC-100.json");
      const enrichedDef: AerospaceDefinition = {
        ...baseDef,
        lifeBoats: 2,
        escapePods: 3,
        originalBuildYear: 2331,
        designType: 0,
      };
      const original = mapAerospaceDefinitionToState(enrichedDef);

      // BLKSmallCraftFile.java:68-70,102-108,147-152,195; Aero.java:437-439
      expect(original).toMatchObject({
        aerospaceSubType: AerospaceSubType.SMALL_CRAFT,
        engineRating: 0,
        lifeBoats: 2,
        escapePods: 3,
        originalBuildYear: 2331,
        designType: 0,
        transporters: baseDef.transporters,
      });

      const origMass = computeAerospaceEditorMass(
        original,
        stateMassOptions(original),
      );
      expect(origMass.available).toBe(true);
      if (!origMass.available) return;
      // Astrolux base is 200t (65t engine); adding 2 lifeboats + 3 escape pods (+35t, TestSmallCraft.java:430)
      // plus originalBuildYear 2331 primitive engine multiplier (65t -> 91t, +26t) = 261t.
      expect(origMass.terms.getWeightEngine).toBe(91);
      expect(origMass.used).toBe(261);

      const store = createAerospaceFromFullState(original);
      const dup = duplicateAerospace(original.id)!.getState();
      expect(dup).toMatchObject({
        lifeBoats: 2,
        escapePods: 3,
        originalBuildYear: 2331,
        designType: 0,
        smallCraftArmorType: original.smallCraftArmorType,
        transporters: original.transporters,
      });
      expect(dup.transporters).not.toBe(original.transporters);
      expect(dup.bays).toEqual(original.bays);
      expect(dup.bays).not.toBe(original.bays);

      const { reopened } = saveAndReopen(original, 'custom-astrolux-full');
      expect(reopened).toMatchObject({
        engineRating: 0,
        lifeBoats: 2,
        escapePods: 3,
        originalBuildYear: 2331,
        designType: 0,
        transporters: original.transporters,
      });
      const reopenedMass = computeAerospaceEditorMass(
        reopened,
        stateMassOptions(reopened),
      );
      expect(reopenedMass.available).toBe(true);
      if (!reopenedMass.available) return;
      expect(reopenedMass.used).toBe(origMass.used);

      // Editing crew strips *quarters lines from transporters; save/reload must NOT resurrect them
      store.getState().setCrew(makeSmallCraftCrew(8, 2, 0));
      const crewEdited = store.getState();
      expect(
        crewEdited.transporters?.some((line) =>
          line.split(':')[0].toLowerCase().includes('quarters'),
        ),
      ).toBe(false);
      expect(
        crewEdited.transporters?.some((line) =>
          line.toLowerCase().startsWith('cargobay:'),
        ),
      ).toBe(true);

      const { reopened: reopenedCrewEdited } = saveAndReopen(
        crewEdited,
        'custom-astrolux-crew-edited',
      );
      expect(reopenedCrewEdited.transporters).toEqual(crewEdited.transporters);
      expect(reopenedCrewEdited.crew).toEqual(crewEdited.crew);
    });

    it('guards invalid/legacy SmallCraft metadata values instead of propagating bogus numbers', () => {
      const baseDef = loadCatalogDefinition("'Astrolux' Staryacht LC-100.json");
      const dirtyDef: AerospaceDefinition = {
        ...baseDef,
        lifeBoats: -2,
        escapePods: 1.5,
        originalBuildYear: -1,
        designType: 9,
        transporters: [''],
      };
      const state = mapAerospaceDefinitionToState(dirtyDef);
      expect(state.lifeBoats).toBeUndefined();
      expect(state.escapePods).toBeUndefined();
      expect(state.originalBuildYear).toBeUndefined();
      expect(state.designType).toBeUndefined();
      expect(state.transporters).toBeUndefined();
    });
  });

  describe('VSTOL, omniPodHeatSinks, and coupled engine rating & thrust', () => {
    it('populates and retains ConvFighter vstol, ASF omniPodHeatSinks, and coupled engine rating/thrust across edits, duplicate, and save/reload', async () => {
      // ConvFighter VSTOL (BLKConvFighterFile.java:165-167; TestAero.java:473-480)
      const cfDef: AerospaceDefinition = {
        ...loadCatalogDefinition('Bluehawk Combat Support Fighter MSF-42.json'),
        vstol: true,
      };
      const cfOrig = mapAerospaceDefinitionToState(cfDef);
      expect(cfOrig.vstol).toBe(true);
      // BLKConvFighterFile.java:118: 50t * 5T = 250
      expect(cfOrig.safeThrust).toBe(5);
      expect(cfOrig.engineRating).toBe(250);
      const cfMass = computeAerospaceEditorMass(
        cfOrig,
        stateMassOptions(cfOrig),
      );
      expect(cfMass.available).toBe(true);
      if (!cfMass.available) return;
      expect(cfMass.terms.getWeightMisc).toBe(2.5);
      expect(cfMass.used).toBe(52.5);

      const cfStore = createAerospaceFromFullState(cfOrig);
      const cfDup = duplicateAerospace(cfOrig.id)!.getState();
      expect(cfDup.vstol).toBe(true);
      expect(cfDup.engineRating).toBe(250);
      const { reopened: cfReopened } = saveAndReopen(
        cfStore.getState(),
        'custom-bluehawk-vstol',
      );
      expect(cfReopened.vstol).toBe(true);
      expect(cfReopened.engineRating).toBe(250);

      // Omni ASF omniPodHeatSinks (BLKAeroSpaceFighterFile.java:96-98)
      const battleTaxiOrig = mapAerospaceDefinitionToState(
        loadCatalogDefinition('Battle Taxi NL-43.json'),
      );
      expect(battleTaxiOrig.omniPodHeatSinks).toBe(8);
      // 100t ASF at 6T -> (6-2)*100 = 400
      expect(battleTaxiOrig.engineRating).toBe(400);

      const scythaDef = await importBlkAerospace(
        aerospaceFixtures.rows,
        'Scytha A.blk',
      );
      const scythaOrig = mapAerospaceDefinitionToState(scythaDef);
      expect(scythaOrig.isOmni).toBe(true);
      expect(scythaOrig.omniPodHeatSinks).toBe(4);
      expect(scythaOrig.engineRating).toBe(360);
      expect(scythaOrig.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_CLAN);

      // Edit coupled thrust 6 -> 7 on Scytha A (90t ASF: (7-2)*90 = 450, no 400 cap)
      const scythaStore = createAerospaceFromFullState(scythaOrig);
      scythaStore.getState().setSafeThrust(7);
      const scythaEdited = scythaStore.getState();
      expect(scythaEdited.engineRating).toBe(450);

      const scythaDup = duplicateAerospace(scythaEdited.id)!.getState();
      expect(scythaDup).toMatchObject({
        isOmni: true,
        omniPodHeatSinks: 4,
        engineType: EngineType.XL_CLAN,
        aerospaceEngineType: AerospaceEngineType.XL,
        safeThrust: 7,
        engineRating: 450,
        fuelTons: scythaEdited.fuelTons,
      });

      const { saved: scythaSaved, reopened: scythaReopened } = saveAndReopen(
        scythaEdited,
        'custom-scytha-edited',
      );
      expect(scythaSaved.omniPodHeatSinks).toBe(4);
      expect(scythaReopened).toMatchObject({
        isOmni: true,
        omniPodHeatSinks: 4,
        safeThrust: 7,
        engineRating: 450,
        engineType: EngineType.XL_CLAN,
        aerospaceEngineType: AerospaceEngineType.XL,
      });

      const editedMass = computeAerospaceEditorMass(scythaEdited);
      const reopenedMass = computeAerospaceEditorMass(scythaReopened);
      expect(editedMass.available).toBe(true);
      expect(reopenedMass.available).toBe(true);
      if (!editedMass.available || !reopenedMass.available) return;
      expect(reopenedMass.terms.getWeightEngine).toBe(
        editedMass.terms.getWeightEngine,
      );
      expect(reopenedMass.used).toBe(editedMass.used);

      // Clearing isOmni clears omniPodHeatSinks and does not resurrect on reload
      scythaStore.getState().setIsOmni(false);
      const { saved: nonOmniSaved, reopened: nonOmniReopened } = saveAndReopen(
        scythaStore.getState(),
        'custom-scytha-non-omni',
      );
      expect(nonOmniSaved.omniPodHeatSinks).toBeUndefined();
      expect(nonOmniReopened.omniPodHeatSinks).toBeUndefined();
    });

    it('derives canonical ASF engine rating from (safeThrust - 2) * trunc(tonnage) when engine.rating is omitted', () => {
      // Sabre SB-27b-EC: 25t ASF, 11T, engine.rating omitted -> (11-2)*25 = 225 (BLKAeroSpaceFighterFile.java:133)
      const sabre = mapAerospaceDefinitionToState(
        loadCatalogDefinition('Sabre SB-27b-EC.json'),
      );
      expect(sabre.engineRating).toBe(225);
      expect(sabre.safeThrust).toBe(11);
      expect(sabre.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
    });
  });
});
