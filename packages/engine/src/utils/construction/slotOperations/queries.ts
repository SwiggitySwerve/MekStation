import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  type MechLocation,
  LOCATION_SLOT_COUNTS,
} from '@/types/construction/CriticalSlotAllocation';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import { isFrameSlotId } from '@/utils/equipment/frameSlots';

import type { KeptCell } from './types';

import { getSlotParts } from './parts';
import { getFixedSlotNames, type ArmActuatorConfig } from './topology';

const SLOTTED_STRUCTURE_TYPES: readonly InternalStructureType[] = [
  InternalStructureType.ENDO_STEEL_IS,
  InternalStructureType.ENDO_STEEL_CLAN,
  InternalStructureType.ENDO_COMPOSITE,
];

const SLOTTED_ARMOR_TYPES: readonly ArmorTypeEnum[] = [
  ArmorTypeEnum.FERRO_FIBROUS_IS,
  ArmorTypeEnum.FERRO_FIBROUS_CLAN,
  ArmorTypeEnum.LIGHT_FERRO,
  ArmorTypeEnum.HEAVY_FERRO,
  ArmorTypeEnum.STEALTH,
  ArmorTypeEnum.REACTIVE,
  ArmorTypeEnum.REFLECTIVE,
];

export function getFixedSlotIndices(
  location: MechLocation,
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
  armActuators?: ArmActuatorConfig,
  cockpitType?: string,
  configuration?: MechConfiguration,
): Set<number> {
  return new Set(
    getFixedSlotNames(
      location,
      engineType,
      engineRating,
      gyroType,
      armActuators,
      cockpitType,
      configuration,
    ).keys(),
  );
}

export function keptSlotsAt(
  keptCells: readonly KeptCell[],
  location: MechLocation,
): number[] {
  return keptCells
    .filter((cell) => cell.location === location)
    .map((cell) => cell.slot);
}

export function getAvailableSlotIndices(
  location: MechLocation,
  engineType: EngineType,
  engineRating: number,
  gyroType: GyroType,
  equipment: readonly IMountedEquipmentInstance[],
  armActuators?: ArmActuatorConfig,
  cockpitType?: string,
  configuration?: MechConfiguration,
  keptCells: readonly KeptCell[] = [],
): number[] {
  const totalSlots = LOCATION_SLOT_COUNTS[location] || 0;
  const fixedSlots = getFixedSlotIndices(
    location,
    engineType,
    engineRating,
    gyroType,
    armActuators,
    cockpitType,
    configuration,
  );

  const usedSlots = new Set(keptSlotsAt(keptCells, location));
  for (const item of equipment) {
    for (const part of getSlotParts(item)) {
      if (part.location === location)
        part.slots.forEach((slot) => usedSlots.add(slot));
    }
  }

  const available: number[] = [];
  for (let i = 0; i < totalSlots; i++) {
    if (!fixedSlots.has(i) && !usedSlots.has(i)) {
      available.push(i);
    }
  }

  return available;
}

export function isUnhittableEquipment(
  equipment: IMountedEquipmentInstance,
): boolean {
  if (isFrameSlotId(equipment.equipmentId)) return true;
  const name = equipment.name.toLowerCase();

  for (const structType of SLOTTED_STRUCTURE_TYPES) {
    if (
      name.includes(structType.toLowerCase()) ||
      equipment.equipmentId.includes('endo')
    ) {
      return true;
    }
  }

  for (const armorType of SLOTTED_ARMOR_TYPES) {
    if (
      name.includes(armorType.toLowerCase()) ||
      equipment.equipmentId.includes('ferro') ||
      equipment.equipmentId.includes('stealth') ||
      equipment.equipmentId.includes('reactive') ||
      equipment.equipmentId.includes('reflective')
    ) {
      return true;
    }
  }

  return false;
}
