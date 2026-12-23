/**
 * MegaMek 48fcb2f64, BLKSmallCraftFile.java:154-163, BLKFile.java:1950-1958,
 * ArmorType.java:96-101,1186,1207, SmallCraft.java:783-795 and
 * TestSmallCraft.java:107-114. mm-data 50f7efef, Bus S-7AC.blk.
 */

import { exportAerospaceUnit } from '@/services/conversion/BlkExportAerospace';
import { smallCraftArmor } from '@/utils/construction/aerospace/armor';
import { computeAerospaceEditorMass } from '@/utils/construction/aerospace/editorMass';

import { mapAerospaceDefinitionToState } from '../aerospaceDefinitionMapper';
import {
  rawBus,
  typed,
  readBus,
  save,
} from './smallCraftArmorSide.roundTrip.test-helpers';

describe('Small Craft component armor identity', () => {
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
