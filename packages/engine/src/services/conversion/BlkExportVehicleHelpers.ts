/**
 * Pure formatting and layout helpers for Vehicle / VTOL / Support Vehicle
 * BLK export (`BlkExportVehicle.ts`).
 */

import type {
  ISupportVehicle,
  ITurretConfiguration,
  IVehicle,
  IVehicleMountedEquipment,
  IVTOL,
} from '@/types/unit/VehicleInterfaces';
import type { VehicleState } from '@/unit-editor/vehicleState';

import {
  EngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
} from '@/types/construction/UnitLocation';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { isLargeSupportVehicle } from '@/utils/construction/vehicle/engine';
import { getVehicleMountFlags } from '@/utils/construction/vehicle/equipmentMounts';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';

import { blkEngineName } from './blkEngineIdentity';
import { formatEngineTypeCode } from './BlkExportServiceCore.formatters';
import { tag } from './BlkExportServiceCore.writers';

export type ExportableVehicleUnit =
  | VehicleState
  | IVehicle
  | IVTOL
  | ISupportVehicle;

export const SIX_SIDE_EXTRA_LOCATIONS: readonly string[] = [
  SuperHeavyVehicleLocation.FRONT_RIGHT,
  SuperHeavyVehicleLocation.FRONT_LEFT,
  SuperHeavyVehicleLocation.REAR_RIGHT,
  SuperHeavyVehicleLocation.REAR_LEFT,
];

export const STANDARD_VEHICLE_BLOCK_ORDER = [
  'Front',
  'Left',
  'Right',
  'Rear',
  'Turret',
  'Rear Turret',
  'Front Turret',
  'Body',
] as const;

export const VTOL_BLOCK_ORDER = [
  'Front',
  'Left',
  'Right',
  'Rear',
  'Rotor',
  'Turret',
  'Body',
] as const;

export const SIX_SIDE_BLOCK_ORDER = [
  'Front',
  'Front Right',
  'Front Left',
  'Rear Right',
  'Rear Left',
  'Rear',
  'Turret',
  'Rear Turret',
  'Front Turret',
  'Body',
] as const;

export function resolveVehicleBlkUnitType(unit: ExportableVehicleUnit): string {
  if (unit.unitType === UnitType.VTOL) return 'VTOL';
  if (unit.unitType === UnitType.SUPPORT_VEHICLE) {
    if (unit.motionType === GroundMotionType.VTOL) return 'SupportVTOL';
    if (isLargeSupportVehicle(unit.tonnage, unit.motionType)) {
      return 'LargeSupportTank';
    }
    return 'SupportTank';
  }
  return 'Tank';
}

export function getArmorMap(
  unit: ExportableVehicleUnit,
): Readonly<Record<string, number>> {
  if ('armorAllocation' in unit) return unit.armorAllocation;
  return unit.armorByLocation;
}

export function getPrimaryTurret(
  unit: ExportableVehicleUnit,
): ITurretConfiguration | null | undefined {
  if ('chinTurret' in unit) return unit.chinTurret;
  if ('turret' in unit) return unit.turret;
  return null;
}

export function getSecondaryTurret(
  unit: ExportableVehicleUnit,
): ITurretConfiguration | null | undefined {
  if ('secondaryTurret' in unit) return unit.secondaryTurret;
  return null;
}

export function formatVehicleEquipmentLine(
  eq: IVehicleMountedEquipment,
): string {
  // A decorator may be followed by more qualifiers (`(PT):SIZE:1.0`,
  // `:OMNI:SIZE:1.0`), and a Rear block already faces its mounts rearward.
  let line = eq.name;
  if (
    eq.isRearMounted &&
    !getVehicleMountFlags(eq.location).isRearMounted &&
    !/^\(R\)\s*/i.test(line)
  ) {
    line = `(R) ${line}`;
  }
  if (eq.isSponsonMounted && !/\(ST\)(?=:|$)/i.test(line)) {
    line = `${line}(ST)`;
  }
  if (eq.isPintleTurretMounted && !/\(PT\)(?=:|$)/i.test(line)) {
    line = `${line}(PT)`;
  }
  if (eq.isOmniPodMounted && !/:OMNI(?=:|$)/i.test(line)) {
    line = `${line}:OMNI`;
  }
  return line;
}

export function resolveVehicleEquipmentBlock(
  eq: IVehicleMountedEquipment,
  hasSecondTurret: boolean,
): string {
  if (eq.location === VehicleLocation.TURRET_2) {
    return 'Front Turret';
  }
  if (
    eq.location === VehicleLocation.TURRET ||
    eq.isTurretMounted ||
    eq.isChinTurretMounted
  ) {
    return hasSecondTurret ? 'Rear Turret' : 'Turret';
  }
  return eq.location;
}

export function resolveVehicleInternalType(
  unit: ExportableVehicleUnit,
): number | undefined {
  if ('internalStructureType' in unit && unit.internalStructureType) {
    return unit.internalStructureType;
  }
  if ('structureType' in unit) {
    if (unit.structureType === VehicleStructureType.ENDO_STEEL) return 2;
    if (unit.structureType === VehicleStructureType.COMPOSITE) return 5;
  }
  return undefined;
}

export function writeEngineTags(
  lines: string[],
  unit: {
    readonly engineType: number | VehicleEngineType;
    readonly clanEngine?: boolean;
  },
  isClanChassis: boolean,
): void {
  if (typeof unit.engineType === 'number') {
    // Validates the numeric code against blk-engine-codes.json.
    blkEngineName(unit.engineType);
    lines.push(tag('engine_type', String(unit.engineType)));
    const { clanEngine } = unit;
    if (
      clanEngine !== undefined &&
      (unit.engineType === 2 || clanEngine !== isClanChassis)
    ) {
      lines.push(tag('clan_engine', String(clanEngine)));
    }
    return;
  }

  const engineType = unit.engineType;
  lines.push(tag('engine_type', formatEngineTypeCode(engineType)));
  if (engineType === EngineType.XL_IS || engineType === EngineType.XL_CLAN) {
    lines.push(tag('clan_engine', String(engineType === EngineType.XL_CLAN)));
  }
}
