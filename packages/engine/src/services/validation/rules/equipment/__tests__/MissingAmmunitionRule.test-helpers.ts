import { TechBase, RulesLevel, Era } from '@/types/enums';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  type IValidatableUnit,
  UnitCategory,
} from '@/types/validation/UnitValidationInterfaces';

import { MissingAmmunitionRule } from '../MissingAmmunitionRule';

export const weapon: IEquipmentItem = {
  id: 'ac-20',
  name: 'AC/20',
  category: EquipmentCategory.BALLISTIC_WEAPON,
  techBase: TechBase.INNER_SPHERE,
  rulesLevel: RulesLevel.STANDARD,
  weight: 14,
  criticalSlots: 10,
  costCBills: 300000,
  battleValue: 178,
  introductionYear: 2500,
  ammoPerTon: 5,
};
export const ammo: IEquipmentItem = {
  ...weapon,
  id: 'ac-20-ammo',
  name: 'AC/20 Ammo',
  weight: 1,
  category: EquipmentCategory.AMMUNITION,
  compatibleWeaponIds: ['ac-20'],
};

export function unit(
  ids: string[],
  catalog = [weapon, ammo],
): IValidatableUnit {
  return {
    id: 'test',
    name: 'Test',
    unitType: UnitType.BATTLEMECH,
    techBase: TechBase.INNER_SPHERE,
    rulesLevel: RulesLevel.STANDARD,
    introductionYear: 3028,
    era: Era.LATE_SUCCESSION_WARS,
    weight: 100,
    cost: 0,
    battleValue: 0,
    heatSinkCount: 10,
    mountedEquipment: ids.map((equipmentId) => ({ equipmentId, weight: 1 })),
    equipmentCatalog: catalog,
  };
}
export function run(input: IValidatableUnit) {
  return MissingAmmunitionRule.validate({
    unit: input,
    unitType: input.unitType,
    unitCategory: UnitCategory.MECH,
    options: {},
    techBase: input.techBase,
    cache: new Map(),
  });
}
