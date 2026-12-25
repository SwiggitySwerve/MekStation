import type { IEquipmentItem } from '@/types/equipment';

import { BattleArmorLocation } from '@/types/construction/UnitLocation';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import {
  createBattleArmorMountedEquipment,
  createDefaultBattleArmorState,
} from '@/unit-editor/battleArmorState';

import { deriveBattleArmorSuitMassFromState } from '../suitMass';

const empty = createDefaultBattleArmorState({
  chassis: 'Added',
  model: 'T',
  techBase: TechBase.INNER_SPHERE,
});

/** Kilograms one bin adds to each suit when the picker adds it. */
function addedKg(id: string, name: string): number {
  const mount = createBattleArmorMountedEquipment(
    { id, name, category: EquipmentCategory.AMMUNITION } as IEquipmentItem,
    'added',
    BattleArmorLocation.BODY,
  );
  const mass = (equipment: (typeof mount)[]) =>
    deriveBattleArmorSuitMassFromState({ ...empty, equipment }).perSuitMassKg ??
    Number.NaN;
  return mass([mount]) - mass([]);
}

// AmmoType.java:14724-14737 (48fcb2f64): one shot in a new bin, 10 kg each;
// AmmoMounted.java:52 loads a new mount with the type's own shot count.
it.each([
  ['ba-srm1', 'BA SRM 1 Ammo', 10],
  ['ba-srm6', 'BA SRM 6 Ammo', 60],
  ['isbatubeartilleryammo-registry', 'BA Tube Artillery Ammo', 30],
])('loads an added %s with its own shot count', (id, name, kg) => {
  expect(addedKg(id, name)).toBe(kg);
});
