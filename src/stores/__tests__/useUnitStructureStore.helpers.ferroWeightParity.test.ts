import { applyArmorTypeChange } from '@/stores/unit/useUnitStructureStore.helpers';
import { ArmorTypeEnum as A } from '@/types/construction/ArmorType';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

it.each([
  [75, 12],
  [100, 15.5],
])('caps a %s-ton biped at %s tons of heavy ferro', (tonnage, expected) => {
  expect(
    applyArmorTypeChange(
      [],
      tonnage,
      MechConfiguration.BIPED,
      19.5,
      A.HEAVY_FERRO,
    ).armorTonnage,
  ).toBe(expected);
});
