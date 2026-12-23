import * as fs from 'node:fs';
import * as path from 'node:path';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { EngineType } from '@/types/construction/EngineType';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';
import { type VehicleValidationInput } from '@/utils/construction/vehicle/vehicleValidation';

export function readCanonicalVehicle(
  fileName: string,
): Record<string, unknown> {
  return JSON.parse(
    fs.readFileSync(
      path.join(process.cwd(), 'public/data/units/vehicles', fileName),
      'utf8',
    ),
  ) as Record<string, unknown>;
}

export function resolveCatalog(id: string, isAmmo?: boolean) {
  return getEquipmentLookupService().getMountedById(id, isAmmo === true);
}

export function makeSupportValidationInput(
  overrides: Partial<VehicleValidationInput> = {},
): VehicleValidationInput {
  return {
    unitType: UnitType.SUPPORT_VEHICLE,
    tonnage: 50,
    motionType: GroundMotionType.TRACKED,
    engineType: EngineType.ICE,
    engineTechRating: 3,
    cruiseMP: 4,
    turretType: TurretType.NONE,
    turretEquipmentWeight: 0,
    turretStructureWeight: 0,
    secondaryTurretType: TurretType.NONE,
    secondaryTurretEquipmentWeight: 0,
    secondaryTurretStructureWeight: 0,
    armorType: ArmorTypeEnum.STANDARD,
    armorAllocation: { Front: 4, Left: 4, Right: 4, Rear: 4 },
    energyWeaponWeight: 0,
    powerAmpWeight: 0,
    structureType: VehicleStructureType.STANDARD,
    totalWeight: 20,
    ...overrides,
  };
}
