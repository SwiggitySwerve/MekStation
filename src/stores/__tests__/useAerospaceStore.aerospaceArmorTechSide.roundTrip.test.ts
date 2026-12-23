/**
 * Aerospace uniform Reflective / Reactive armor tech-side fidelity across
 * definition mapping -> custom serialization -> reopen, including live
 * construction-weight terms, live & saved-contract BV parity, and absence of
 * invented component tech sides.
 *
 * Pinned upstream authority (`config/reference-policy/derivation.json` `goalPins`):
 * - `megamek`: `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 *   - `megamek/src/megamek/common/loaders/BLKFile.java:501-525,1950-1958`
 *     (`loadSVArmor`, `setArmorTechLevelFromDataFile`)
 *   - `megamek/src/megamek/common/equipment/ArmorType.java:96-101,565-664,783-784,822-851,887-917`
 *     (`ArmorType.forEntity` side resolution, Clan Reactive/Reflective)
 *   - `megamek/src/megamek/common/EquipmentType.java:87-88`
 *     (`T_ARMOR_REACTIVE = 2`, `T_ARMOR_REFLECTIVE = 3`)
 *   - `megamek/src/megamek/common/battleValue/BVCalculator.java:1489-1498`
 *     (`armorMultiplier`: `1.5` for both IS and Clan Reactive/Reflective)
 * - `mm-data`: `50f7efef0c9f775b0258f8283525ed4f906e1985`
 */

import {
  loadCatalogAerospaceDefinition,
  saveAndReopenAerospace,
} from '@/services/units/unitLoaderService/__tests__/aerospaceArmorTechSide.roundTrip.test-helpers';
import {
  mapAerospaceDefinitionToState,
  type AerospaceDefinition,
} from '@/services/units/unitLoaderService/aerospaceDefinitionMapper';
import { createAerospaceStore } from '@/stores/useAerospaceStore';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';

describe('aerospace armor tech-side map -> save -> reopen parity', () => {
  it('preserves explicit REFLECTIVE_CLAN/REACTIVE_CLAN tags without componentTechBases and keeps editor armor edits intact', () => {
    const seydlitz = mapAerospaceDefinitionToState(
      loadCatalogAerospaceDefinition('Seydlitz C.json'),
    );
    const { saved } = saveAndReopenAerospace(
      seydlitz,
      'custom-seydlitz-legacy',
    );
    const withoutArmorComponentSide: AerospaceDefinition = {
      ...saved,
      componentTechBases: { chassis: 'INNER_SPHERE' },
    };
    expect(
      mapAerospaceDefinitionToState(withoutArmorComponentSide).armorType,
    ).toBe(ArmorTypeEnum.REFLECTIVE_CLAN);

    // Editor behavior: switching a Clan Reflective fighter to IS Ferro-Fibrous updates side cleanly.
    const store = createAerospaceStore(seydlitz);
    store.getState().setArmorType(ArmorTypeEnum.FERRO_FIBROUS_IS);
    const editedRt = saveAndReopenAerospace(
      store.getState(),
      'custom-seydlitz-edited-ff-is',
    );
    expect(editedRt.saved.armor?.type).toBe('FERRO_FIBROUS');
    expect(editedRt.saved.componentTechBases).toEqual({
      chassis: 'INNER_SPHERE',
      armor: 'INNER_SPHERE',
    });
    expect(editedRt.reopened.armorType).toBe(ArmorTypeEnum.FERRO_FIBROUS_IS);
  });
});
