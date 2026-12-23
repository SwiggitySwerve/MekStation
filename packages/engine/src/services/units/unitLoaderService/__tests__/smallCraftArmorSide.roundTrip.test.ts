/**
 * MegaMek 48fcb2f64, BLKSmallCraftFile.java:154-163, BLKFile.java:1950-1958,
 * ArmorType.java:96-101,1186,1207, SmallCraft.java:783-795 and
 * TestSmallCraft.java:107-114. mm-data 50f7efef, Bus S-7AC.blk.
 */
import { resolveAerospaceArmorBudget } from '@/components/customizer/aerospace/useAerospaceArmorBudget';
import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import fixtures from '@/services/units/handlers/__tests__/fixtures/source-load-legality.json';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import {
  buildDuplicateAerospaceState,
  mergeAerospaceDraftState,
} from '@/stores/aerospaceStoreRegistry';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { UnitContract } from '@/types/contracts';
import { TechBase } from '@/types/enums/TechBase';
import { getEraForYear } from '@/types/temporal/Era';
import { pickPersistedAerospaceState } from '@/unit-editor/unitDraftPersistence';
import { smallCraftArmor } from '@/utils/construction/aerospace/armor';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';
import { serializeCustomAerospaceState } from '@/utils/serialization/CustomUnitSerializer';

import { mapAerospaceDefinitionToState } from '../aerospaceDefinitionMapper';
import { isDefinitionForFamily } from '../definitionTypes';

const rawBus = fixtures.nativeValidity.rows.find((r) =>
  r.path.endsWith('/Bus S-7AC.blk'),
)!.content;
function typed(data: unknown) {
  const def = UnitContract.parse(data);
  if (!isDefinitionForFamily('aerospace', def))
    throw Error('Expected aerospace');
  return def;
}
async function readBus(text = rawBus) {
  const loaded = await importBLKDefinition(text);
  if (!loaded.success) throw Error(JSON.stringify(loaded.error));
  return typed(loaded.data.definition);
}
function save(state: ReturnType<typeof mapAerospaceDefinitionToState>) {
  const saved = serializeCustomAerospaceState(state, {
    id: 'custom-bus',
    chassis: state.chassis,
    variant: state.model,
    era: getEraForYear(state.year),
  });
  return typed(JSON.parse(JSON.stringify(saved)));
}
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
  it('keeps the effective armor level through native export and import', async () => {
    const state = mapAerospaceDefinitionToState(await readBus());
    const exported = exportAerospaceUnit(state);
    expect(exported.success).toBe(true);
    expect(exported.content).toContain('<armor_tech>\n1\n</armor_tech>');
    const reopened = await readBus(exported.content!);
    expect(reopened.componentTechBases?.armor).toBe('INNER_SPHERE');
    expect(mapAerospaceDefinitionToState(reopened).armorTonnage).toBe(11);
  });
  it('honors an explicit -1 as non-Clan and uses the unit side only for absent levels', async () => {
    const explicit = rawBus.replace(
      /(<armor_tech_level>\s*)1(\s*<\/armor_tech_level>)/i,
      '$1-1$2',
    );
    expect(explicit).not.toBe(rawBus);
    expect((await readBus(explicit)).componentTechBases?.armor).toBe(
      'INNER_SPHERE',
    );
    const missing = await readBus(
      rawBus.replace(/<armor_tech_level>[^<]+<\/armor_tech_level>/i, ''),
    );
    const inherited = mapAerospaceDefinitionToState(missing);
    expect(inherited.armorTonnage).toBe(9);
    expect(save(inherited).componentTechBases?.armor).toBeUndefined();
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
  it('uses the stated side of native ferro-aluminum for both the editor budget and the weight document', async () => {
    const source = await readBus();
    const state = mapAerospaceDefinitionToState(
      typed({ ...source, armor: { ...source.armor, type: 'FERRO_ALUMINUM' } }),
    );
    expect(smallCraftArmor(state).pointsPerTon).toBe(17.92);
    expect(state.armorTonnage).toBe(10);
    expect(computeAerospaceEditorMass(state)).toMatchObject({
      available: true,
      terms: { getWeightArmor: 10 },
    });
    expect(mapAerospaceDefinitionToState(save(state)).armorTonnage).toBe(10);
  });
});
