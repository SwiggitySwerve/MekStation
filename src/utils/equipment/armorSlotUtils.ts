/**
 * Armor Slot Utilities
 *
 * Functions for creating armor equipment items (e.g., Ferro-Fibrous or Stealth slots).
 * All created items are configuration-based (isRemovable: false).
 */

import { getMTFMaterialMarker } from '@/services/conversion/MTFVocabulary';
import {
  ArmorTypeEnum,
  getArmorDefinition,
} from '@/types/construction/ArmorType';
import { TechBase } from '@/types/enums/TechBase';
import { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { ARMOR_SLOTS_EQUIPMENT_ID } from './equipmentConstants';
import { createMaterialMarkerEquipment } from './materialMarkerEquipment';

export function createArmorEquipmentList(
  armorType: ArmorTypeEnum,
): IMountedEquipmentInstance[] {
  const armorDef = getArmorDefinition(armorType);
  if (!armorDef || armorDef.criticalSlots === 0) {
    return [];
  }

  const marker = getMTFMaterialMarker(
    armorType,
    'armor-marker',
    armorDef.techBase === TechBase.CLAN,
  );
  if (!marker) throw new Error(`No native marker identity for ${armorType}`);
  return [createMaterialMarkerEquipment(marker, armorDef.criticalSlots)];
}

export function filterOutArmorSlots(
  equipment: readonly IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  return equipment.filter(
    (e) => !e.equipmentId.startsWith(ARMOR_SLOTS_EQUIPMENT_ID),
  );
}
