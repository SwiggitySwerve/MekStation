/**
 * MegaMek 48fcb2f64, BLKSmallCraftFile.java:154-163, BLKFile.java:1950-1958,
 * ArmorType.java:96-101,1186,1207, SmallCraft.java:783-795 and
 * TestSmallCraft.java:107-114. mm-data 50f7efef, Bus S-7AC.blk.
 */
import { resolveAerospaceArmorBudget } from '@/components/customizer/aerospace/useAerospaceArmorBudget';
import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import {
  typed,
  readBus,
  save,
} from '@/services/units/unitLoaderService/__tests__/smallCraftArmorSide.roundTrip.test-helpers';
import { mapAerospaceDefinitionToState } from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import {
  buildDuplicateAerospaceState,
  mergeAerospaceDraftState,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { pickPersistedAerospaceState } from '@/unit-editor/unitDraftPersistence';
import { smallCraftArmor } from '@/utils/construction/aerospace/armor';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';

function checkBus(state: ReturnType<typeof mapAerospaceDefinitionToState>) {
  expect(state.techBase).toBe(TechBase.CLAN);
  expect(state.armorTonnage).toBe(11);
  expect(smallCraftArmor(state)).toMatchObject({
    pointsPerTon: 16,
    availablePoints: 196,
    maximumPoints: 380,
  });
  expect(resolveAerospaceArmorBudget(state)).toMatchObject({
    allocatedPoints: 196,
    availablePoints: 196,
    maximumPoints: 380,
    unallocatedPoints: 0,
  });
  expect(computeAerospaceEditorMass(state)).toMatchObject({
    available: true,
    exact: 82.5,
    terms: { getWeightArmor: 11 },
  });
}
describe('Small Craft component armor identity', () => {
  it('prices the native Bus independently of its Clan hull through save, copy and draft hydration', async () => {
    const source = await readBus();
    expect(source).toMatchObject({
      techBase: 'CLAN',
      componentTechBases: { armor: 'INNER_SPHERE' },
      armor: { type: 'AEROSPACE' },
    });
    const state = mapAerospaceDefinitionToState(source);
    checkBus(state);
    const saved = save(state);
    expect(saved.componentTechBases).toEqual({ armor: 'INNER_SPHERE' });
    checkBus(mapAerospaceDefinitionToState(saved));
    checkBus(buildDuplicateAerospaceState(state));
    const defaults = mapAerospaceDefinitionToState({
      ...source,
      componentTechBases: undefined,
    });
    checkBus(
      mergeAerospaceDraftState(
        defaults,
        JSON.parse(JSON.stringify(pickPersistedAerospaceState(state))),
        'copy',
      ),
    );
  });
  it('keeps explicit Clan armor on an IS hull and clears the imported side on a material change', async () => {
    const source = await readBus();
    const state = mapAerospaceDefinitionToState(
      typed({
        ...source,
        techBase: 'INNER_SPHERE',
        componentTechBases: { armor: 'CLAN' },
      }),
    );
    expect(state.techBase).toBe(TechBase.INNER_SPHERE);
    expect(smallCraftArmor(state).pointsPerTon).toBe(20);
    expect(state.armorTonnage).toBe(9);
    expect(save(state).componentTechBases?.armor).toBe('CLAN');
    const store = createAerospaceStore(state);
    store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    const edited = store.getState();
    expect(edited.smallCraftArmorType).toBeUndefined();
    expect(smallCraftArmor(edited).pointsPerTon).toBe(17.92);
    expect(save(edited).componentTechBases?.armor).toBeUndefined();
    expect(exportAerospaceUnit(edited).content).toContain(
      '<armor_tech>\n1\n</armor_tech>',
    );
  });
});
