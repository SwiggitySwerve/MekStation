/**
 * Internal Structure Slot Utilities
 *
 * Functions for creating internal structure equipment items (e.g., Endo Steel slots).
 * All created items are configuration-based (isRemovable: false).
 */

import { getMTFMaterialMarker } from '@/services/conversion/MTFVocabulary';
import {
  InternalStructureType,
  getInternalStructureDefinition,
} from '@/types/construction/InternalStructureType';
import { TechBase } from '@/types/enums/TechBase';
import { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { INTERNAL_STRUCTURE_EQUIPMENT_ID } from './equipmentConstants';
import { createMaterialMarkerEquipment } from './materialMarkerEquipment';

export function createInternalStructureEquipmentList(
  structureType: InternalStructureType,
): IMountedEquipmentInstance[] {
  const structureDef = getInternalStructureDefinition(structureType);
  if (!structureDef || structureDef.criticalSlots === 0) {
    return [];
  }

  const marker = getMTFMaterialMarker(
    structureType,
    'structure-marker',
    structureDef.techBase === TechBase.CLAN,
  );
  if (!marker)
    throw new Error(`No native marker identity for ${structureType}`);
  return [createMaterialMarkerEquipment(marker, structureDef.criticalSlots)];
}

export function filterOutInternalStructure(
  equipment: readonly IMountedEquipmentInstance[],
): IMountedEquipmentInstance[] {
  return equipment.filter(
    (e) => !e.equipmentId.startsWith(INTERNAL_STRUCTURE_EQUIPMENT_ID),
  );
}
