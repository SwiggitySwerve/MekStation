/**
 * FixedWingSupport armor material through aerospace store drafts, actions and
 * duplication. The pinned upstream references are on the engine's
 * `fwsArmorMaterialFlow.test.ts`.
 */

import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import {
  clearAllAerospaceStores,
  createAerospaceFromFullState,
  duplicateAerospace,
  hydrateOrCreateAerospace,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import { AerospaceSubType } from '@/types/unit/AerospaceInterfaces';
import { createDefaultAerospaceState } from '@/unit-editor/aerospaceState';
import {
  buildFwsBlk,
  importFwsOrThrow,
} from '@/utils/construction/aerospace/__tests__/fwsArmorMaterialFlow.test-helpers';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

describe('FixedWingSupport armor material, side, protection, and BAR split flow', () => {
  beforeEach(() => {
    clearAllAerospaceStores();
    localStorage.clear();
  });

  afterEach(() => {
    clearAllAerospaceStores();
  });

  // BLKFile.java:501-525 and ArmorType.java:96-101. Exercise the actual
  // custom-library and draft serializers, including overrides on pure chassis.
  it.each([
    ['IS Level 3', '1', '2', 'CLAN', ArmorTypeEnum.FERRO_FIBROUS_CLAN],
    [
      'Mixed (IS Chassis) Advanced',
      '1',
      '2',
      'CLAN',
      ArmorTypeEnum.FERRO_FIBROUS_CLAN,
    ],
    ['Clan Level 3', '1', '1', 'INNER_SPHERE', ArmorTypeEnum.FERRO_FIBROUS_IS],
    ['IS Level 3', '2', '2', 'CLAN', ArmorTypeEnum.REACTIVE_CLAN],
    ['IS Level 3', '3', '2', 'CLAN', ArmorTypeEnum.REFLECTIVE_CLAN],
    ['Clan Level 3', '2', '1', 'INNER_SPHERE', ArmorTypeEnum.REACTIVE],
    ['Clan Level 3', '3', '1', 'INNER_SPHERE', ArmorTypeEnum.REFLECTIVE],
    ['IS Level 3', '10', undefined, undefined, ArmorTypeEnum.COMMERCIAL],
    ['IS Level 3', '0', undefined, undefined, ArmorTypeEnum.STANDARD],
    ['IS Level 3', '43', undefined, undefined, ArmorTypeEnum.STANDARD],
  ] as const)(
    'retains %s armor %s and its separate protection through draft, library, and re-export',
    async (type, code, level, side, armorType) => {
      const source = buildFwsBlk({
        type,
        armor_type: code,
        armor_tech_level: level,
        barrating: '7',
      });
      const state = mapAerospaceDefinitionToState(
        await importFwsOrThrow(source),
      );
      const store = createAerospaceFromFullState(state);
      const id = store.getState().id;
      const identity = {
        id,
        chassis: state.chassis,
        variant: state.model,
        era: Era.DARK_AGE,
      };
      const before = computeAerospaceEditorMass(state);
      if (!before.available) throw new Error('Initial mass unavailable');
      clearAllAerospaceStores(false);
      const draft = hydrateOrCreateAerospace(id, {
        name: 'Fallback',
        tonnage: 40,
        techBase: TechBase.INNER_SPHERE,
      }).getState();
      const saved = JSON.parse(
        JSON.stringify(serializeCustomAerospaceState(draft, identity)),
      );
      if (!isDefinitionForFamily('aerospace', saved))
        throw new Error('Missing aerospace save');
      const reopened = mapAerospaceDefinitionToState(saved);
      const exported = exportAerospaceUnit(reopened);
      expect(exported.errors).toEqual([]);
      const reimported = mapAerospaceDefinitionToState(
        await importFwsOrThrow(exported.content!),
      );
      for (const current of [draft, reopened, reimported]) {
        expect(current.usesBarArmor).toBe(code === '43');
        expect(current.barMaterialRating).toBe(code === '43' ? 2 : undefined);
        expect(current.barRating).toBe(7);
        expect(current.armorType).toBe(armorType);
        const result = computeAerospaceEditorMass(current);
        if (!result.available) throw new Error('Reopened mass unavailable');
        expect(result.terms.getWeightArmor).toBe(before.terms.getWeightArmor);
      }
      expect(saved.componentTechBases?.armor).toBe(side);
    },
  );

  describe('legacy BAR state preservation, store mutations, duplication, and serialization identity', () => {
    it('updates FWS armor mode cleanly on store actions and retains usesBarArmor & barMaterialRating across duplicate', () => {
      const base = createDefaultAerospaceState({
        name: 'Store Mutator FWS',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      });
      const store = createAerospaceFromFullState({
        ...base,
        usesBarArmor: true,
        barRating: 6,
        barMaterialRating: 10,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
      });

      const dupBar = duplicateAerospace(store.getState().id, 'Copy BAR')!;
      expect(dupBar.getState().usesBarArmor).toBe(true);
      expect(dupBar.getState().barRating).toBe(6);
      expect(dupBar.getState().barMaterialRating).toBe(10);

      // Selecting Commercial switches off BAR material and assigns BAR 5 (SVArmorTab.java:132-140)
      store.getState().setArmorType(ArmorTypeEnum.COMMERCIAL);
      expect(store.getState().armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(store.getState().usesBarArmor).toBe(false);
      expect(store.getState().barMaterialRating).toBeUndefined();
      expect(store.getState().barRating).toBe(5);

      // Editing protection barRating keeps Commercial non-BAR material
      store.getState().setSupportRating('barRating', 6);
      expect(store.getState().usesBarArmor).toBe(false);
      expect(store.getState().armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(store.getState().barRating).toBe(6);

      const dupNonBar = duplicateAerospace(store.getState().id, 'Copy Comm')!;
      expect(dupNonBar.getState().usesBarArmor).toBe(false);
      expect(dupNonBar.getState().armorType).toBe(ArmorTypeEnum.COMMERCIAL);
      expect(dupNonBar.getState().barRating).toBe(6);
      expect(dupNonBar.getState().barMaterialRating).toBeUndefined();

      // Setting barMaterialRating re-enables BAR material
      store.getState().setSupportRating('barMaterialRating', 8);
      expect(store.getState().usesBarArmor).toBe(true);
      expect(store.getState().armorType).toBe(ArmorTypeEnum.STANDARD);
      expect(store.getState().barMaterialRating).toBe(8);
      expect(store.getState().barRating).toBe(6);

      // Switching away from ConventionalFighter clears FWS BAR fields
      store.getState().setAerospaceSubType(AerospaceSubType.AEROSPACE_FIGHTER);
      expect(store.getState().usesBarArmor).toBeUndefined();
      expect(store.getState().barRating).toBeUndefined();
      expect(store.getState().barMaterialRating).toBeUndefined();
    });

    it('rejects invalid explicit barMaterialRating in editor mass and BLK export without falling back to barRating', () => {
      const base = createDefaultAerospaceState({
        name: 'Invalid Split FWS',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      });
      const store = createAerospaceStore({
        ...base,
        usesBarArmor: true,
        barRating: 7,
        barMaterialRating: 11,
        structuralTechRating: 3,
        engineTechRating: 3,
        armorTechRating: 3,
      });

      const mass = computeAerospaceEditorMass(store.getState());
      expect(mass.available).toBe(false);

      const exported = exportAerospaceUnit(store.getState());
      expect(exported.success).toBe(false);
    });
  });
});
