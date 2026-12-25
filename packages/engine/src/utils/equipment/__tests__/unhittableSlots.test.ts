import { ARMOR_DEFINITIONS } from '@/types/construction/ArmorType';
import { INTERNAL_STRUCTURE_DEFINITIONS } from '@/types/construction/InternalStructureType';
import vocabulary from '@/types/formats/mtf-component-vocabulary.json';

import { createArmorEquipmentList } from '../armorSlotUtils';
import { frameSlotSheetName } from '../frameSlots';
import { createInternalStructureEquipmentList } from '../internalStructureSlotUtils';
import {
  isReactiveArmorSlotName,
  isUnhittableSlotName,
} from '../unhittableSlots';

describe('the slots a critical hit cannot find', () => {
  it('are all armor and structure markers of a unit file', () => {
    const markers = Object.keys(vocabulary.criticalSlotMarkers);
    expect(markers.filter((name) => !isUnhittableSlotName(name))).toEqual([]);
  });

  it('are all armor and structure types the customizer places', () => {
    const names = [...ARMOR_DEFINITIONS, ...INTERNAL_STRUCTURE_DEFINITIONS]
      .filter(({ criticalSlots }) => criticalSlots > 0)
      .map(({ name }) => name);
    expect(names.filter((name) => !isUnhittableSlotName(name))).toEqual([]);
  });

  it('are the same in a save that wrote their ids', () => {
    const ids = ARMOR_DEFINITIONS.flatMap(({ type }) =>
      createArmorEquipmentList(type).map(({ equipmentId }) => equipmentId),
    );
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => !isUnhittableSlotName(id))).toEqual([]);
  });

  it('are the same as the record sheet prints them', () => {
    const ids = [
      ...ARMOR_DEFINITIONS.flatMap(({ type }) =>
        createArmorEquipmentList(type),
      ),
      ...INTERNAL_STRUCTURE_DEFINITIONS.flatMap(({ type }) =>
        createInternalStructureEquipmentList(type),
      ),
    ].map(({ equipmentId }) => equipmentId);
    const printed = ids.flatMap((id) =>
      [true, false].flatMap((isClan) =>
        [true, false].flatMap(
          (isMixed) => frameSlotSheetName(id, { isClan, isMixed }) ?? [],
        ),
      ),
    );
    expect(printed).toEqual(
      expect.arrayContaining(['Endo Steel [Clan]', 'Heat-Dissipating']),
    );
    expect(printed.filter((name) => !isUnhittableSlotName(name))).toEqual([]);
  });

  it.each([
    'ISCASE',
    'ISCASE (OMNIPOD)',
    'CLCASE',
    'CASE',
    'ISCASEII',
    'CLCASEII (OMNIPOD)',
    'CASE II',
    'Triple Strength Myomer',
    'Industrial Triple Strength Myomer',
    'Prototype TSM',
    'EIInterface',
    // As the record sheet names them.
    'Endo-Composite',
    'Endo-Composite [Clan]',
    'Heat-Dissipating',
    'Impact-Resistant',
    'Anti-Penetrative Ablation',
    'Ballistic-Reinforced',
    'Ferro-Lamellor',
  ])('include %s', (name) => {
    expect(isUnhittableSlotName(name)).toBe(true);
  });

  // `hittable` stays true for these in MiscType.java.
  it.each([
    'ISSuperCooledMyomer',
    'Blue Shield Particle Field Damper',
    'Mek Null Signature System',
    'Chameleon Light Polarization Shield',
    'ISModularArmor',
    'IS HarJel',
    'ISShoulderTurret',
    'ISMASC',
    'Medium Laser',
    'Fusion Engine',
    'Shoulder',
    '',
  ])('do not include %s', (name) => {
    expect(isUnhittableSlotName(name)).toBe(false);
  });

  it('are Reactive armor only for its own types', () => {
    expect(
      ['IS Reactive', 'Clan Reactive', 'Reactive', 'Reactive (Clan)'].every(
        isReactiveArmorSlotName,
      ),
    ).toBe(true);
    expect(isReactiveArmorSlotName('IS Reflective')).toBe(false);
  });
});
