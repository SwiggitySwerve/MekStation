/**
 * Focused paid-armor vs patchwork allocated-points tests for Aerospace editor
 * armor actions (`aerospaceArmorActions.ts`).
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestAero.java:1105-1109` (`hasPatchworkArmor` -> `getWeightAllocatedArmor`,
 *     uniform -> `getWeightArmor`)
 *   - `TestSmallCraft.java:844` (`getWeightArmor`)
 *   - `TestSupportVehicle.java:1563-1565` (`getWeightArmor` = `supportVee.getArmorWeight()`)
 *   - `BLKAeroSpaceFighterFile.java:181-184` (asymmetric Right/Left Wing patchwork)
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `ASStructureTab.java:474-485,748-759` (cap on armor type change, preserve
 *     uniform `armorTonnage`, recompute patchwork `armorTonnage`)
 *   - `DSStructureTab.java:536-543` (preserve SmallCraft `armorTonnage` on arc edit)
 *   - `SVArmorTab.java:132-145,239-249` (FWS cap on armor type change, preserve uniform budget)
 *   - `MVFArmorView.java:232-241`, `ArmorAllocationView.java:254-260` (patchwork guards)
 */

import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '@/services/units/unitLoaderService/definitionTypes';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { Era } from '@/types/temporal/Era';
import {
  createDefaultAerospaceState,
  type AerospaceState,
} from '@/unit-editor/aerospaceState';
import { loadCatalogAerospaceState } from '@/utils/construction/aerospace/__tests__/editorMass.test-helpers';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

function loadCatalogAerospace(fileName: string) {
  const loaded = loadCatalogAerospaceState(fileName);
  return { ...loaded, store: createAerospaceStore(loaded.state) };
}

describe('aerospaceArmorActions — deliberate paid armor vs patchwork allocated armor', () => {
  it('preserves deliberate paid armorTonnage on redistribution and clearAllArmor for uniform Fighter, SmallCraft, and FWS', () => {
    const ahab = loadCatalogAerospace('Ahab AHB-443.json');
    expect(ahab.store.getState().armorTonnage).toBe(15.5);
    ahab.store.getState().setArcArmor(AerospaceLocation.NOSE, 0);
    expect(ahab.store.getState().armorTonnage).toBe(15.5);
    ahab.store.getState().clearAllArmor();
    expect(ahab.store.getState().armorTonnage).toBe(15.5);

    const astrolux = loadCatalogAerospace("'Astrolux' Staryacht LC-100.json");
    const initialScTonnage = astrolux.store.getState().armorTonnage;
    expect(initialScTonnage).toBe(5);
    astrolux.store.getState().setArcArmor(AerospaceLocation.NOSE, 0);
    expect(astrolux.store.getState().armorTonnage).toBe(5);
    astrolux.store.getState().clearAllArmor();
    expect(astrolux.store.getState().armorTonnage).toBe(5);

    const fws = createAerospaceStore({
      ...createDefaultAerospaceState({
        name: 'Stork Probe',
        tonnage: 80,
        techBase: TechBase.INNER_SPHERE,
        isConventional: true,
        isFixedWingSupport: true,
      }),
      usesBarArmor: true,
      barRating: 10,
      armorTechRating: 3,
      structuralTechRating: 3,
      engineTechRating: 3,
      armorTonnage: 5.5,
      armorAllocation: {
        [AerospaceLocation.NOSE]: 26,
        [AerospaceLocation.LEFT_WING]: 21,
        [AerospaceLocation.RIGHT_WING]: 21,
        [AerospaceLocation.AFT]: 16,
      },
    });
    fws.getState().setArcArmor(AerospaceLocation.NOSE, 0);
    expect(fws.getState().armorTonnage).toBe(5.5);
    fws.getState().clearAllArmor();
    expect(fws.getState().armorTonnage).toBe(5.5);
  });

  it('normalizes -0 in setArmorTonnage to +0', () => {
    const store = createAerospaceStore(
      createDefaultAerospaceState({
        name: 'Zero Probe',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
    );
    store.getState().setArmorTonnage(-0);
    expect(Object.is(store.getState().armorTonnage, -0)).toBe(false);
    expect(store.getState().armorTonnage).toBe(0);
  });

  it('caps uniform fighter armorTonnage at new maximumTonnage on setArmorType without reducing valid paid tonnage below max', () => {
    // 50 t ASF: max 400 pts -> Standard max 25.0 t, Clan Ferro-Aluminum max 21.0 t (ASStructureTab.java:481-484).
    const maxStore = createAerospaceStore({
      ...createDefaultAerospaceState({
        name: 'Cap Probe',
        tonnage: 50,
        techBase: TechBase.CLAN,
      }),
      armorType: ArmorTypeEnum.STANDARD,
      armorTonnage: 25,
    });
    maxStore.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_CLAN);
    expect(maxStore.getState().armorTonnage).toBe(21);

    // Valid paid tonnage below new max must stay preserved (Ahab 90 t: 15.5 t <= 36.5 t Heavy FA max).
    const ahab = loadCatalogAerospace('Ahab AHB-443.json');
    ahab.store.getState().setArmorType(ArmorTypeEnum.HEAVY_FERRO);
    expect(ahab.store.getState().armorTonnage).toBe(15.5);
  });

  it('syncs patchwork fighter armorTonnage with computeAerospaceEditorMass and editor save on setArcArmor and clearAllArmor (Nanook)', () => {
    const { store } = loadCatalogAerospace(
      "Sangihe Shrike-Thrush 'Nanook'.json",
    );
    expect(store.getState().armorTonnage).toBe(5.5);

    // Increase Nose 32 -> 48 (+16 Standard pts -> raw 6.375 t -> ceilHalf = 6.5 t).
    store.getState().setArcArmor(AerospaceLocation.NOSE, 48);
    const massAfterRaise = computeAerospaceEditorMass(store.getState());
    expect(massAfterRaise.available).toBe(true);
    if (!massAfterRaise.available) return;
    expect(massAfterRaise.terms.getWeightAllocatedArmor).toBe(6.5);
    expect(store.getState().armorTonnage).toBe(6.5);

    const savedRaise = serializeCustomAerospaceState(store.getState(), {
      id: 'nanook-raise',
      chassis: store.getState().chassis,
      variant: 'Raised',
      era: Era.CIVIL_WAR,
    });
    expect(savedRaise.aerospaceEditor.armorTonnage).toBe(6.5);

    // clearAllArmor on patchwork zeroes both arcs and armorTonnage so editor and portable saves agree.
    store.getState().clearAllArmor();
    const massAfterClear = computeAerospaceEditorMass(store.getState());
    expect(massAfterClear.available).toBe(true);
    if (!massAfterClear.available) return;
    expect(massAfterClear.terms.getWeightAllocatedArmor).toBe(0);
    expect(store.getState().armorTonnage).toBe(0);

    const savedClear = serializeCustomAerospaceState(store.getState(), {
      id: 'nanook-clear',
      chassis: store.getState().chassis,
      variant: 'Cleared',
      era: Era.CIVIL_WAR,
    });
    expect(savedClear.aerospaceEditor.armorTonnage).toBe(0);
    const portable = {
      ...savedClear,
      aerospaceEditor: undefined,
    };
    const parsedPortable = UnitContract.parse(portable);
    if (!isDefinitionForFamily('aerospace', parsedPortable)) {
      throw new Error('Expected aerospace portable contract');
    }
    expect(mapAerospaceDefinitionToState(parsedPortable).armorTonnage).toBe(0);
  });

  it('uses per-arc patchwork density (asymmetric Hardened code 4 = 8 pts/t) when syncing patchwork fighter armorTonnage', () => {
    const base: AerospaceState = {
      ...createDefaultAerospaceState({
        name: 'Asymmetric Hardened',
        tonnage: 50,
        techBase: TechBase.INNER_SPHERE,
      }),
      armorType: ArmorTypeEnum.PATCHWORK,
      armorTypeByArc: { NOSE: 0, RIGHT_WING: 4, LEFT_WING: 0, AFT: 0 },
      armorTonnage: 0,
    };
    const store = createAerospaceStore(base);

    // 32 pts Hardened (8 pts/t) in Right Wing = 4.0 t (not 2.0 t at Standard 16 pts/t).
    store.getState().setArcArmor(AerospaceLocation.RIGHT_WING, 32);
    const mass = computeAerospaceEditorMass(store.getState());
    expect(mass.available).toBe(true);
    if (!mass.available) return;
    expect(mass.terms.getWeightAllocatedArmor).toBe(4);
    expect(store.getState().armorTonnage).toBe(4);
  });

  it('guards patchwork fighter against manual setArmorTonnage and autoAllocateArmor without wiping patchwork arcs', () => {
    const { store } = loadCatalogAerospace(
      "Sangihe Shrike-Thrush 'Nanook'.json",
    );
    const before = store.getState();

    store.getState().setArmorTonnage(10);
    store.getState().autoAllocateArmor();

    expect(store.getState()).toBe(before);
    expect(store.getState().armorTonnage).toBe(5.5);
    expect(store.getState().armorAllocation).toEqual({
      [AerospaceLocation.NOSE]: 32,
      [AerospaceLocation.LEFT_WING]: 20,
      [AerospaceLocation.RIGHT_WING]: 20,
      [AerospaceLocation.AFT]: 14,
    });
  });

  it.each([
    [3, 48],
    [3.125, 50],
  ])(
    'spreads every point of %s tons of fighter armor (%i points)',
    (tons, points) => {
      const store = createAerospaceStore(
        createDefaultAerospaceState({
          name: 'Spread Probe',
          tonnage: 50,
          techBase: TechBase.INNER_SPHERE,
        }),
      );
      store.getState().setArmorTonnage(tons);
      store.getState().autoAllocateArmor();

      const spread = Object.values(store.getState().armorAllocation);
      expect(spread.reduce((sum, arc) => sum + arc, 0)).toBe(points);
    },
  );
});
