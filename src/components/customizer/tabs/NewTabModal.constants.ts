/** @spec openspec/specs/multi-unit-tabs/spec.md */
import {
  DEFAULT_UNIT_TEMPLATE,
  type IMechTemplate,
} from '@/stores/unitTemplates';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryMotive } from '@/types/unit/InfantryInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';

export type UnitSetup =
  | { unitType: UnitType.BATTLEMECH; template: IMechTemplate }
  | {
      unitType: UnitType.VEHICLE | UnitType.VTOL;
      techBase: TechBase;
      tonnage: number;
      cruiseMP: number;
    }
  | {
      unitType: UnitType.AEROSPACE | UnitType.CONVENTIONAL_FIGHTER;
      techBase: TechBase;
      tonnage: number;
      safeThrust: number;
    }
  | {
      unitType: UnitType.BATTLE_ARMOR;
      techBase: TechBase;
      weightClass: BattleArmorWeightClass;
      squadSize: number;
    }
  | {
      unitType: UnitType.INFANTRY;
      techBase: TechBase;
      infantryMotive: InfantryMotive;
    }
  | { unitType: UnitType.PROTOMECH; tonnage: number };

export type CreateUnit = (setup: UnitSetup) => string;
export const BLANK_MECH: UnitSetup = {
  unitType: UnitType.BATTLEMECH,
  template: DEFAULT_UNIT_TEMPLATE,
};

export const UNIT_TYPES = [
  { value: UnitType.BATTLEMECH, name: 'BattleMech' },
  { value: UnitType.VEHICLE, name: 'Vehicle' },
  { value: UnitType.AEROSPACE, name: 'Aerospace' },
  { value: UnitType.BATTLE_ARMOR, name: 'Battle Armor' },
  { value: UnitType.INFANTRY, name: 'Infantry' },
  { value: UnitType.PROTOMECH, name: 'ProtoMech' },
] as const;

export type SupportedUnitType = (typeof UNIT_TYPES)[number]['value'];

export const VEHICLE_TEMPLATES = [
  {
    id: 'light-veh',
    name: 'Light Vehicle',
    tonnage: 20,
    cruiseMP: 6,
  },
  {
    id: 'medium-veh',
    name: 'Medium Vehicle',
    tonnage: 40,
    cruiseMP: 5,
  },
  {
    id: 'heavy-veh',
    name: 'Heavy Vehicle',
    tonnage: 60,
    cruiseMP: 4,
  },
  {
    id: 'assault-veh',
    name: 'Assault Vehicle',
    tonnage: 80,
    cruiseMP: 3,
  },
] as const;

export const AEROSPACE_TEMPLATES = [
  {
    id: 'light-aero',
    name: 'Light Fighter',
    tonnage: 20,
    safeThrust: 7,
  },
  {
    id: 'medium-aero',
    name: 'Medium Fighter',
    tonnage: 45,
    safeThrust: 5,
  },
  {
    id: 'heavy-aero',
    name: 'Heavy Fighter',
    tonnage: 75,
    safeThrust: 4,
  },
  {
    id: 'assault-aero',
    name: 'Assault Fighter',
    tonnage: 100,
    safeThrust: 3,
  },
] as const;

export const PROTOMECH_TEMPLATES = [
  { id: 'light-proto', name: 'Light ProtoMech', tonnage: 3 },
  { id: 'medium-proto', name: 'Medium ProtoMech', tonnage: 5 },
  { id: 'heavy-proto', name: 'Heavy ProtoMech', tonnage: 7 },
  { id: 'assault-proto', name: 'Assault ProtoMech', tonnage: 9 },
] as const;

export const INFANTRY_MOTIVES = [
  { value: InfantryMotive.FOOT, name: 'Foot' },
  { value: InfantryMotive.JUMP, name: 'Jump' },
  { value: InfantryMotive.MOTORIZED, name: 'Motorized' },
  { value: InfantryMotive.MECHANIZED_TRACKED, name: 'Tracked' },
  { value: InfantryMotive.MECHANIZED_WHEELED, name: 'Wheeled' },
  { value: InfantryMotive.MECHANIZED_HOVER, name: 'Hover' },
  { value: InfantryMotive.MECHANIZED_VTOL, name: 'VTOL' },
] as const;
