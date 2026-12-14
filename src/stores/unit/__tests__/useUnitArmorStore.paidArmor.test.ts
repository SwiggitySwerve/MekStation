/**
 * Focused paid-armor vs allocated-points tests for BattleMech editor armor
 * actions (`useUnitArmorStore.ts`) across uniform and patchwork BattleMechs.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek` `48fcb2f64a1b3f2d575707ce5653dad64927b587`:
 *   - `TestEntity.java:584-616,1017-1021` (`getWeightArmor` = `getLabArmorTonnage`
 *     for uniform armor vs `getWeightAllocatedArmor` for patchwork armor)
 *   - `TestMek.java:705-709` (non-patchwork over-allocation check)
 *   - `MtfFile.java:622` (`mek.setArmorTonnage(mek.getArmorWeight())`)
 * - `megameklab` `62bf19360382049e2e6a1e8f24e859e27bdc5878`:
 *   - `BMStructureTab.java:1467-1473,1597-1610` (`armorPointsChanged` preserves
 *     uniform `armorTonnage` and recomputes patchwork `armorTonnage`)
 *   - `MVFArmorView.java:232-241` (patchwork disables direct tonnage/maximize controls)
 *   - `ArmorAllocationView.java:254-260` (patchwork hides auto-allocate)
 * - `openspec/specs/armor-diagram/spec.md` (tonnage-first uniform armor workflow)
 */

import fs from 'node:fs';
import path from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { getEquipmentRegistry } from '@/services/equipment/EquipmentRegistry';
import { parseUnit } from '@/services/units/unitLoaderService/unitContractAdapter';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { createUnitStore } from '@/stores/useUnitStore';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { Era } from '@/types/temporal/Era';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import { serializeCustomUnitState } from '@/utils/serialization/CustomUnitSerializer';
import {
  getMechConstructionSelections,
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

function loadCatalogMech(relPath: string) {
  const raw = JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/battlemechs', relPath),
      'utf8',
    ),
  );
  const loader = new UnitLoaderService();
  const state = loader.mapToUnitState(raw, true);
  return { loader, raw, state, store: createUnitStore(state) };
}

function measureLiveWeight(store: ReturnType<typeof createUnitStore>): {
  armorWeight: number;
  totalWeight: number;
  isValid: boolean;
} {
  const state = store.getState();
  const selections = getMechConstructionSelections(state);
  const { weights } = getEditorMechWeight(
    state.tonnage,
    selections,
    state.armorTonnage,
    state.configuration,
  );
  const assessment = projectMechWeight(state, weights.totalStructuralWeight);
  return {
    armorWeight: weights.armorWeight,
    totalWeight: assessment.allocatedWeight,
    isValid: assessment.isValid,
  };
}

describe('useUnitArmorStore — deliberate paid armor vs patchwork allocated armor', () => {
  beforeAll(async () => {
    await getEquipmentRegistry().initialize();
    await getEquipmentLookupService().initialize();
  });

  it('preserves deliberate uniform paid armor tonnage on redistribution and clearAllArmor (Atlas AS7-D)', () => {
    const { store } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    expect(store.getState().armorTonnage).toBe(19);
    expect(measureLiveWeight(store)).toEqual({
      armorWeight: 19,
      totalWeight: 100,
      isValid: true,
    });

    // Lowering CT armor to redistribute points must NOT forcibly reduce paid tonnage.
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 0, 0);
    expect(store.getState().armorTonnage).toBe(19);
    expect(store.getState().armorAllocation[MechLocation.CENTER_TORSO]).toBe(0);
    expect(store.getState().armorAllocation.centerTorsoRear).toBe(0);
    expect(measureLiveWeight(store)).toEqual({
      armorWeight: 19,
      totalWeight: 100,
      isValid: true,
    });

    // clearAllArmor clears allocated points while preserving paid tonnage for re-allocation.
    store.getState().clearAllArmor();
    expect(store.getState().armorTonnage).toBe(19);
    store.getState().autoAllocateArmor();
    const allocatedAfterAuto = Object.values(
      store.getState().armorAllocation,
    ).reduce((sum, pts) => sum + (pts ?? 0), 0);
    expect(allocatedAfterAuto).toBe(304);
  });

  it('rejects non-finite armor tonnage and non-finite location armor edits without corrupting state', () => {
    const { store } = loadCatalogMech(
      '2-star-league/standard/Atlas AS7-D.json',
    );
    store.getState().markModified(false);
    const before = store.getState();

    store.getState().setArmorTonnage(Number.NaN);
    store.getState().setArmorTonnage(Number.POSITIVE_INFINITY);
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, Number.NaN);
    store
      .getState()
      .setLocationArmor(MechLocation.CENTER_TORSO, 47, Number.NaN);

    expect(store.getState()).toBe(before);
    expect(store.getState().armorTonnage).toBe(19);
    expect(store.getState().armorAllocation[MechLocation.CENTER_TORSO]).toBe(
      47,
    );
    expect(store.getState().armorAllocation.centerTorsoRear).toBe(14);
  });

  it('syncs patchwork BattleMech armorTonnage and live overweight check on setLocationArmor and clearAllArmor (Victor VTR-9K2 St. James)', () => {
    const { loader, store } = loadCatalogMech(
      '5-civil-war/standard/Victor VTR-9K2 (St. James).json',
    );
    // 120 IS FF (6.6964 t) + 124 Standard (7.75 t) = 14.4464 t -> ceilHalf = 14.5 t; exact 80.0 t.
    expect(store.getState().armorTonnage).toBe(14.5);
    expect(measureLiveWeight(store)).toEqual({
      armorWeight: 14.5,
      totalWeight: 80,
      isValid: true,
    });

    // Adding +1 Standard CT point pushes raw patchwork mass to 14.5089 t -> 15.0 t (80.5 t OVERWEIGHT).
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 35, 15);
    expect(store.getState().armorTonnage).toBe(15);
    expect(measureLiveWeight(store)).toEqual({
      armorWeight: 15,
      totalWeight: 80.5,
      isValid: false,
    });

    const savedOver = serializeCustomUnitState(store.getState(), {
      id: 'victor-over',
      chassis: store.getState().chassis,
      variant: store.getState().model,
      era: Era.CIVIL_WAR,
    });
    const reopenedOver = loader.mapToUnitState(parseUnit(savedOver), true);
    expect(reopenedOver.armorTonnage).toBe(15);

    // Zeroing CT (35 + 15 = 50 Standard pts removed -> 120/17.92 + 75/16 = 11.3839 -> 11.5 t).
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 0, 0);
    expect(store.getState().armorTonnage).toBe(11.5);
    expect(measureLiveWeight(store)).toEqual({
      armorWeight: 11.5,
      totalWeight: 77,
      isValid: true,
    });

    const savedReduced = serializeCustomUnitState(store.getState(), {
      id: 'victor-reduced',
      chassis: store.getState().chassis,
      variant: store.getState().model,
      era: Era.CIVIL_WAR,
    });
    expect(
      loader.mapToUnitState(parseUnit(savedReduced), true).armorTonnage,
    ).toBe(11.5);

    // clearAllArmor on patchwork drops both allocated points and armorTonnage to 0 t.
    store.getState().clearAllArmor();
    expect(store.getState().armorTonnage).toBe(0);
    expect(measureLiveWeight(store)).toEqual({
      armorWeight: 0,
      totalWeight: 65.5,
      isValid: true,
    });
  });

  it('guards patchwork BattleMech against manual setArmorTonnage, maximizeArmor, and autoAllocateArmor', () => {
    const { store } = loadCatalogMech(
      '5-civil-war/standard/Victor VTR-9K2 (St. James).json',
    );
    store.getState().markModified(false);
    const before = store.getState();

    store.getState().setArmorTonnage(5);
    store.getState().maximizeArmor();
    store.getState().autoAllocateArmor();

    expect(store.getState()).toBe(before);
    expect(store.getState().armorTonnage).toBe(14.5);
    expect(store.getState().armorAllocation[MechLocation.CENTER_TORSO]).toBe(
      34,
    );
  });

  it('recomputes mixed-tech patchwork BattleMech tonnage using per-location techBaseByLocation rates', () => {
    const loader = new UnitLoaderService();
    const state = loader.mapToUnitState(
      {
        id: 'mixed-patchwork-edit',
        chassis: 'Example',
        techBase: 'CLAN',
        tonnage: 90,
        armor: {
          type: 'PATCHWORK',
          allocation: { CENTER_TORSO: { front: 30, rear: 10 } },
          typeByLocation: { CENTER_TORSO: 1 },
          techBaseByLocation: { CENTER_TORSO: 'CLAN' },
        },
        criticalSlots: {
          CENTER_TORSO: ['Clan Ferro-Fibrous'],
        },
      },
      true,
    );
    const store = createUnitStore(state);
    // 40 pts Clan FF (19.2 pts/t) = 2.0833 t -> 2.5 t.
    expect(store.getState().armorTonnage).toBe(2.5);

    // Raising CT to 55/40 (95 pts Clan FF): 95 / 19.2 = 4.9479 t -> 5.0 t (IS FF would be 5.5 t; Standard would be 6.0 t).
    store.getState().setLocationArmor(MechLocation.CENTER_TORSO, 45, 10);
    // 55 / 19.2 = 2.8645 t -> 3.0 t (Standard 55 / 16 = 3.4375 -> 3.5 t).
    expect(store.getState().armorTonnage).toBe(3);
  });
});
