import { blkEngineCode } from '@/services/conversion/blkEngineIdentity';
import { BlkParserService } from '@/services/conversion/BlkParserService';
import { SupportVehicleUnitHandler } from '@/services/units/handlers/SupportVehicleUnitHandler';
import { TechBase } from '@/types/enums/TechBase';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { SupportVehicleSizeClass } from '@/types/unit/VehicleInterfaces';

import { type VehicleSourceRuleInput } from '../sourceRules';

const blkParser = new BlkParserService();

export const supportHandler = new SupportVehicleUnitHandler();

export function parseSupportBlk(content: string) {
  const parsed = blkParser.parse(content);
  if (!parsed.success) throw new Error(JSON.stringify(parsed.error));
  const res = supportHandler.parse(parsed.data.document);
  if (!res.success) throw new Error(JSON.stringify(res.error));
  return res.data.unit;
}

export type SupportSourceInput = Extract<
  VehicleSourceRuleInput,
  { readonly unitType: UnitType.SUPPORT_VEHICLE }
> & {
  readonly engineTechRating?: number;
  readonly fuelTonnage?: number;
};

export function supportSourceInput(
  overrides: Partial<SupportSourceInput> = {},
): SupportSourceInput {
  return {
    unitType: UnitType.SUPPORT_VEHICLE,
    sizeClass: SupportVehicleSizeClass.MEDIUM,
    barRating: 7,
    armorTechRating: 3,
    engineTechRating: 3,
    tonnage: 40,
    motionType: GroundMotionType.WHEELED,
    movement: { cruiseMP: 4, jumpMP: 0 },
    engineType: blkEngineCode('ICE'),
    engineRating: 160,
    armorType: 48,
    equipment: [],
    techBase: TechBase.INNER_SPHERE,
    metadata: { year: 3050 },
    totalArmorPoints: 20,
    maxArmorPoints: 88,
    armorByLocation: { Front: 8, Left: 4, Right: 4, Rear: 4 },
    ...overrides,
  };
}
