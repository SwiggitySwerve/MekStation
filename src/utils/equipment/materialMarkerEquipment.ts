import type {
  ICriticalSlotPart,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';

/** Fixed spreadable armor/structure mounts; native names remain vocabulary-owned.
 * @spec openspec/changes/recover-spreadable-material-markers/specs/unit-services/spec.md
 */
import {
  getMTFCriticalSlotMarker,
  getMTFMaterialMarker,
  type IMTFCriticalSlotMarker,
} from '@/services/conversion/MTFVocabulary';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { generateUnitId } from '@/utils/uuid';

import { createConfigurationMountedEquipment } from './configurationMountedEquipment';
import {
  ARMOR_SLOTS_EQUIPMENT_ID,
  INTERNAL_STRUCTURE_EQUIPMENT_ID,
} from './equipmentConstants';

export function getMaterialMarkerIdentity(
  id: string | undefined,
): IMTFCriticalSlotMarker | undefined {
  if (!id) return undefined;
  const prefix = [
    ARMOR_SLOTS_EQUIPMENT_ID,
    INTERNAL_STRUCTURE_EQUIPMENT_ID,
  ].find((p) => id.startsWith(`${p}-`));
  if (!prefix) return undefined;
  const name = id.slice(prefix.length + 1);
  // Accept pre-existing configuration factory IDs when reopening older designs.
  const kind =
    prefix === ARMOR_SLOTS_EQUIPMENT_ID ? 'armor-marker' : 'structure-marker';
  const marker =
    getMTFCriticalSlotMarker(name) ??
    getMTFMaterialMarker(name, kind) ??
    getMTFMaterialMarker(name, kind, true);
  return marker?.kind === kind ? marker : undefined;
}
export function isMaterialMarkerEquipment(
  item: Pick<IMountedEquipmentInstance, 'equipmentId'>,
): boolean {
  return getMaterialMarkerIdentity(item.equipmentId) !== undefined;
}
export function createMaterialMarkerEquipment(
  marker: IMTFCriticalSlotMarker,
  criticalSlots: number,
  parts: readonly ICriticalSlotPart[] = [],
): IMountedEquipmentInstance {
  const prefix =
    marker.kind === 'armor-marker'
      ? ARMOR_SLOTS_EQUIPMENT_ID
      : INTERNAL_STRUCTURE_EQUIPMENT_ID;
  return createConfigurationMountedEquipment({
    instanceId: generateUnitId(),
    equipmentId: `${prefix}-${marker.name}`,
    name: marker.name,
    category: EquipmentCategory.STRUCTURAL,
    weight: 0,
    heat: 0,
    criticalSlots,
    techBase:
      marker.techBase === 'CLAN' ? TechBase.CLAN : TechBase.INNER_SPHERE,
    location: parts[0]?.location,
    slots: parts[0]?.slots,
    spreadSlots: parts.slice(1),
  });
}
