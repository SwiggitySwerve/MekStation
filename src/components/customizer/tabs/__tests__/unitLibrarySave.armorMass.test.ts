import { renderHook } from '@testing-library/react';

import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import {
  buildEditableMechProjectionInput,
  projectEditableMech,
} from '@/services/construction/editableMechProjection';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { UnitLoaderService } from '@/services/units/unitLoaderService/unitLoader';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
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

// MegaMek 48fcb2f64 TestEntity.java:584-586,1017-1021. The lab charges
// the uniform budget while the sheet shows only the points actually placed.
it('uses the unsaved armor budget in the editor and its projection', async () => {
  const tab = await openCanonical('atlas-as7-d');
  const store = getUnitStore(tab.id)!;
  const current = () =>
    projectEditableMech(buildEditableMechProjectionInput(store.getState()), 3);
  expect(observe(tab.id).weight).toBe(19);
  store.getState().clearAllArmor();
  for (const paid of [19, 15.5, 0]) {
    store.getState().setArmorTonnage(paid);
    expect(observe(tab.id).weight).toBe(paid);
    expect(current().armorTonnage).toBe(paid);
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
