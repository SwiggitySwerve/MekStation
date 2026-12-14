import { renderHook } from '@testing-library/react';

import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { CalculationService } from '@/services/construction/CalculationService';
import {
  buildEditableArmorAllocation,
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { ValidationService } from '@/services/construction/ValidationService';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { createEmptyArmorAllocation } from '@/types/construction/ArmorAllocation';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { getMechConstructionSelections } from '@/utils/validation/mechValidationProjection';

import { clearSaveFamilies } from './saveStateFamilies.test-support';
import { open, save } from './unitLibraryIdentity.test-support';

async function openCanonical(id: string) {
  const index = await getCanonicalUnitService().getIndex({
    family: 'battlemechs',
    strict: true,
  });
  const entry = index.find((unit) => unit.id === id);
  if (!entry) throw new Error(`Missing canonical BattleMech ${id}`);
  return open(entry, 'canonical');
}

function observe(tabId: string) {
  const state = getUnitStore(tabId)!.getState();
  const selections = getMechConstructionSelections(state);
  const { result, unmount } = renderHook(() =>
    useUnitCalculations(
      state.tonnage,
      selections,
      state.armorTonnage,
      state.configuration,
    ),
  );
  const weight = result.current.armorWeight;
  unmount();
  return {
    type: state.armorType,
    sourceType: state.bvContext?.source.armor?.type,
    weight,
  };
}

// MegaMek 48fcb2f64 TestEntity.java:588-615, ArmorType.java:417,718,761,
// 1073,1100,1131. Whole and Patchwork armor round up once to the half ton.
it.each([
  ['demolitionmech-wi-dm', 'INDUSTRIAL', 8],
  ['mackie-msk-6s', 'PRIMITIVE', 20],
  ['catapult-ii-cplt-l7l', 'HEAT_DISSIPATING', 18.5],
  ['berserker-brz-d4', 'IMPACT_RESISTANT', 21],
  ['grand-dragon-drg-10k', 'ANTI_PENETRATIVE_ABLATION', 16],
  // mm-data 50f7efef meks/XTRs/Pirates/Victor VTR-9K2 St. James.mtf:43–54:
  // 124 standard points plus 120 IS Ferro-Fibrous points, including rear faces.
  ['victor-vtr-9k2-st-james', 'PATCHWORK', 14.5],
] as const)(
  'preserves read-only armor mass through a library save of %s',
  async (id, sourceType, weight) => {
    const loaded = await openCanonical(id);
    const before = observe(loaded.id);
    expect(await save(loaded.id, 'armor')).toMatchObject({ kind: 'saved' });
    clearSaveFamilies();
    useTabManagerStore.setState({ tabs: [], activeTabId: null });
    localStorage.clear();
    resetUnitRepository();
    resetVersionRepository();
    const [listed] = await customUnitApiService.list();
    const reopened = await open(mapCustomUnitIndexEntry(listed), 'custom');
    const expected = { type: ArmorTypeEnum.STANDARD, sourceType, weight };
    expect([before, observe(reopened.id)]).toEqual([expected, expected]);
  },
);

it.each([
  ['mackie-msk-6s', 20],
  ['victor-vtr-9k2-st-james', 14.5],
] as const)(
  'uses the current allocation and retained armor in both construction services for %s',
  async (id, expected) => {
    const tab = await openCanonical(id);
    const state = getUnitStore(tab.id)!.getState();
    // Exercise allocation-only callers independently of the editor's paid budget.
    // Force both controls overweight so validation exposes its computed mass.
    const mech = {
      ...projectEditableMech(buildEditableMechProjectionInput(state), 4),
      armorTonnage: undefined,
      tonnage: 10,
    };
    const empty = {
      ...mech,
      armorAllocation: buildEditableArmorAllocation(
        createEmptyArmorAllocation(),
      ),
    };
    const calc = new CalculationService();
    const validator = new ValidationService();
    const mass = (unit: typeof mech) =>
      Number(validator.validateWeight(unit)[0]?.details?.totalWeight);
    expect(
      calc.calculateTotals(mech).totalWeight -
        calc.calculateTotals(empty).totalWeight,
    ).toBe(expected);
    expect(mass(mech) - mass(empty)).toBe(expected);
    const replacement = { ...mech, armorType: ArmorTypeEnum.HARDENED };
    expect(mass(replacement) - mass(empty)).toBe(
      Math.ceil(calc.calculateTotals(mech).totalArmorPoints / 4) / 2,
    );
  },
);

// MegaMek 48fcb2f64 TestEntity.java:584-586,1017-1021. The lab charges
// the uniform budget while the sheet shows only the points actually placed.
it('uses the unsaved armor budget in the editor, construction service and weight validation', async () => {
  const tab = await openCanonical('atlas-as7-d');
  const store = getUnitStore(tab.id)!;
  const calc = new CalculationService();
  const validator = new ValidationService();
  const current = () => ({
    ...projectEditableMech(
      buildEditableMechProjectionInput(store.getState()),
      3,
    ),
    // Keep the chassis overweight so validation exposes the computed total.
    tonnage: 10,
  });
  const original = calc.calculateTotals(current());
  expect(observe(tab.id).weight).toBe(19);
  store.getState().clearAllArmor();
  for (const paid of [19, 15.5, 0]) {
    store.getState().setArmorTonnage(paid);
    const mech = current();
    const expected = original.totalWeight - 19 + paid;
    expect(observe(tab.id).weight).toBe(paid);
    expect(calc.calculateTotals(mech)).toMatchObject({
      totalWeight: expected,
      totalArmorPoints: 0,
    });
    expect(validator.validateWeight(mech)[0]?.details?.totalWeight).toBe(
      expected,
    );
  }
});

// MtfFile.java:483–525 and ArmorType.java:388,417,426,450 at 48fcb2f64.
// Code 1 can be either IS (17.92 points/t) or Clan (19.2 points/t).
it.each([
  [undefined, ['IS Ferro-Fibrous'], 5.5],
  [undefined, ['Clan Ferro-Fibrous'], 5],
  ['CLAN', ['IS Ferro-Fibrous'], 5],
  [undefined, ['IS Ferro-Fibrous', 'Clan Ferro-Fibrous'], 6],
  [undefined, ['IS Endo Steel'], 6],
  [undefined, [], 6],
] as const)(
  'checks local Patchwork evidence for %s with %j',
  (side, markers, expected) => {
    const state = new UnitLoaderService().mapToUnitState(
      {
        id: 'mixed-patchwork',
        chassis: 'Example',
        techBase: 'CLAN',
        tonnage: 90,
        armor: {
          type: 'PATCHWORK',
          allocation: { CENTER_TORSO: { front: 60, rear: 35 } },
          typeByLocation: { CENTER_TORSO: 1 },
          techBaseByLocation: side ? { CENTER_TORSO: side } : undefined,
        },
        criticalSlots: {
          CENTER_TORSO: markers,
          LEFT_ARM: ['Clan Ferro-Fibrous'],
        },
      },
      true,
    );
    expect(state.armorTonnage).toBe(expected);
  },
);
