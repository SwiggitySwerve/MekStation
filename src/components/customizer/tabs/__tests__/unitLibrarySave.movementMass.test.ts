import { renderHook } from '@testing-library/react';

import type { UnitState } from '@/unit-editor/unitState';

import { useUnitCalculations } from '@/hooks/useUnitCalculations';
import { extractMechBuildConfigFromUnitState } from '@/lib/campaign/customizer/campaignCustomizerSession';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { customUnitApiService } from '@/services/units/CustomUnitApiService';
import { mapCustomUnitIndexEntry } from '@/services/units/unitIndexMapper';
import { resetUnitRepository } from '@/services/units/UnitRepository';
import { resetVersionRepository } from '@/services/units/VersionRepository';
import { getUnitStore } from '@/stores/unitStoreRegistry';
import { useTabManagerStore } from '@/stores/useTabManagerStore';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
import { validateConstruction } from '@/utils/construction/constructionRules/validation';
import { getEditorMechWeight } from '@/utils/construction/editorMechWeight';
import {
  JumpJetType,
  calculateJumpJetWeight,
} from '@/utils/construction/movementCalculations';
import { createEnhancementEquipmentList } from '@/utils/equipment/enhancementEquipmentUtils';
import {
  getMechConstructionSelections,
  projectMechWeight,
} from '@/utils/validation/mechValidationProjection';

import { clearSaveFamilies } from './saveStateFamilies.test-support';
import { open, save } from './unitLibraryIdentity.test-support';

function observe(state: UnitState) {
  const { result, unmount } = renderHook(() =>
    useUnitCalculations(
      state.tonnage,
      getMechConstructionSelections(state),
      state.armorTonnage,
      state.configuration,
    ),
  );
  const { conversionWeight, jumpJetWeight, totalStructuralWeight } =
    result.current;
  unmount();
  return {
    conversionWeight,
    jumpJetWeight,
    total: projectMechWeight(state, totalStructuralWeight).allocatedWeight,
  };
}
async function load(id: string) {
  const entry = (
    await getCanonicalUnitService().getIndex({
      family: 'battlemechs',
      strict: true,
    })
  ).find((e) => e.id === id);
  if (!entry) throw new Error(id);
  const tab = await open(entry, 'canonical');
  return getUnitStore(tab.id)!.getState();
}

// MegaMek 48fcb2f64 TestMek.java:191-200, MiscType.java:496-503,528-543,
// 684-687,696-701,867-890. Totals from the committed Java reference.
it.each([
  ['caesar-ces-4r', 70, 0, 0],
  ['dasher-a', 20, 0, 0],
  ['charger-c', 80, 0, 0],
  ['bombard-bmb-1x', 50, 0, 0],
  ['balius-u', 65, 0, 0],
  ['nova-cat-f', 70, 12, 0],
  ['super-griffin-grf-2n-x', 60, 6, 0],
  ['spider-sdr-8x', 30, 4, 0],
  ['flamberge-2', 70, 12, 0],
  ['jackalope-jlp-ka', 30, 2, 0],
  ['jackalope-jlp-kw-wolpertinger', 30, 5, 0],
  ['jade-hawk-jhk-03', 75, 3, 0],
  ['hatamoto-kaeru-htm-35x', 80, 0, 0],
  ['spindrift-aquatic-securitymech-sdt-1a', 30, 0, 0],
  ['thunder-fox-tft-c3', 55, 0, 0],
  ['arion-unknown', 35, 0, 4],
  ['boreas-a', 60, 0, 6],
  ['notos-a', 60, 0, 6],
] as const)(
  'charges installed movement systems once before and after saving %s',
  async (id, total, jumpJetWeight, conversionWeight) => {
    const first = await load(id);
    const before = observe(first);
    expect(await save(first.id, 'motion')).toMatchObject({ kind: 'saved' });
    clearSaveFamilies();
    useTabManagerStore.setState({ tabs: [], activeTabId: null });
    localStorage.clear();
    resetUnitRepository();
    resetVersionRepository();
    const [entry] = await customUnitApiService.list();
    const tab = await open(mapCustomUnitIndexEntry(entry), 'custom');
    const after = observe(getUnitStore(tab.id)!.getState());
    expect({ before, after }).toEqual({
      before: { total, jumpJetWeight, conversionWeight },
      after: { total, jumpJetWeight, conversionWeight },
    });
  },
);

// MegaMek 48fcb2f64 Mek.java:1938-1983 and MiscType.java:867-890,1924-1933.
it.each([
  ['jade-hawk-jhk-03', 4, 3, 3],
  ['nova-cat-f', 6, 12, 12],
  ['hatamoto-kaeru-htm-35x', 4, 0, 0],
] as const)(
  'prices installed jets in the refit and validation for %s',
  async (id, jumpMP, weight, slots) => {
    const state = await load(id);
    const target = extractMechBuildConfigFromUnitState(state);
    const step = validateConstruction(target).steps.find((s) => s.step === 8);
    expect(state.jumpMP).toBe(jumpMP);
    expect({
      weight: step?.weight ?? 0,
      slots: step?.criticalSlots ?? 0,
    }).toEqual({ weight, slots });
    expect(
      projectMechWeight(
        state,
        getEditorMechWeight(
          state.tonnage,
          getMechConstructionSelections(state),
          state.armorTonnage,
          state.configuration,
        ).weights.totalStructuralWeight,
      ).allocatedWeight,
    ).toBe(observe(state).total);
  },
);

it('does not charge a retained MASC twice when the editor has placed the system', async () => {
  const state = await load('caesar-ces-4r');
  const equipment = [
    ...state.equipment,
    ...createEnhancementEquipmentList(
      MovementEnhancementType.MASC,
      state.tonnage,
      TechBase.INNER_SPHERE,
      0,
    ),
  ];
  expect(observe({ ...state, equipment }).total).toBe(70);
});
it('charges the one-ton minimum for Clan MASC on an ultralight chassis', () => {
  // MegaMek 48fcb2f64 MiscType.java:542.
  const mounts = createEnhancementEquipmentList(
    MovementEnhancementType.MASC,
    10,
    TechBase.CLAN,
    0,
  );
  expect(mounts.reduce((sum, item) => sum + item.weight, 0)).toBe(1);
});
it('recomputes retained supercharger mass when the engine changes', async () => {
  const state = await load('bombard-bmb-1x');
  const edit = { ...state, engineRating: 300 };
  const bare = { ...edit, bvContext: undefined };
  // MiscType.java:532-543 (48fcb2f64). The 300 XXL engine weighs 6.5 t.
  expect(observe(edit).total - observe(bare).total).toBe(1);
});
it('uses the edited jet type even when the source still has standard jet cells', async () => {
  const state = await load('jackalope-jlp-ka');
  expect(
    observe({ ...state, jumpJetType: JumpJetType.IMPROVED }).jumpJetWeight,
  ).toBe(4);
});
it('weights one mechanical booster by the declared size and rounds only once', () => {
  expect(calculateJumpJetWeight(35, 2, JumpJetType.MECHANICAL)).toBe(3.5);
  expect(calculateJumpJetWeight(35, 1, JumpJetType.MECHANICAL)).toBe(2);
});

it('keeps refitted prototype improved jump jets after saving', async () => {
  const first = await load('super-griffin-grf-2n-x');
  first.setEngineRating(180); // Walk 3, run 5.
  const jetsOf = ({ jumpMP, jumpJetType, equipment }: UnitState) => ({
    jumpMP,
    jumpJetType,
    jets: equipment
      .filter(({ name }) => /jump jet/i.test(name))
      .map(({ equipmentId, weight }) => [equipmentId, weight]),
  });
  const before = getUnitStore(first.id)!.getState();
  expect(jetsOf(before)).toEqual({
    jumpMP: 5,
    jumpJetType: JumpJetType.PROTOTYPE_IMPROVED,
    jets: Array(5).fill(['prototype-improved-jump-jet', 1]),
  });
  const weights = observe(before);
  expect(await save(first.id, 'refit')).toMatchObject({ kind: 'saved' });
  clearSaveFamilies();
  useTabManagerStore.setState({ tabs: [], activeTabId: null });
  localStorage.clear();
  resetUnitRepository();
  resetVersionRepository();

  const [entry] = await customUnitApiService.list();
  const tab = await open(mapCustomUnitIndexEntry(entry), 'custom');

  const after = getUnitStore(tab.id)!.getState();
  expect(jetsOf(after)).toEqual(jetsOf(before));
  expect(observe(after)).toEqual(weights);
});
