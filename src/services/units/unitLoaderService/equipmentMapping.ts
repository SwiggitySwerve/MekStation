/**
 * Unit Loader Service - Equipment Mapping
 *
 * Functions for mapping equipment arrays from serialized units to mounted equipment instances.
 *
 * @spec openspec/specs/unit-services/spec.md
 */

import type { ISerializedEquipmentInput } from '@/types/unit/UnitSerialization';

import { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { EquipmentCategory } from '@/types/equipment';
import { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import { sizeRoboticControl } from '@/utils/construction/roboticControl';
import { logger } from '@/utils/logger';

import { mapMechLocation } from './componentMappers';
import {
  getCriticalSlotsForLocation,
  restoreCriticalSlotEquipmentWithDiagnostics,
  type ICriticalSlotEquipmentResult,
  type CriticalSlotSystemContext,
} from './criticalSlotEquipment';
import { resolveEquipmentId } from './equipmentResolution';
import { mountedDefinitionFields } from './mountedDefinitionFields';
import { createSourceMountIdAllocator } from './mountInstanceId';

type UnitCriticalSlots = Readonly<Record<string, ReadonlyArray<string | null>>>;

/**
 * Map equipment array to IMountedEquipmentInstance array
 * Looks up equipment from the equipment database to get full properties.
 * Uses multiple resolution strategies including ID normalization and aliasing.
 */
export function mapEquipmentWithDiagnostics(
  equipment: readonly ISerializedEquipmentInput[] | undefined,
  unitTechBase: TechBase,
  unitTechBaseMode: TechBaseMode,
  unitCriticalSlots: UnitCriticalSlots | undefined,
  tonnage?: number,
  isOmni = false,
  systems?: CriticalSlotSystemContext,
): ICriticalSlotEquipmentResult {
  const serialized = equipment ?? [];

  const nextMountId = createSourceMountIdAllocator();
  const mapped = serialized.map((item) => {
    const location = mapMechLocation(item.location);
    const instanceId = nextMountId(location, item.id);
    const locationCriticalSlots = getCriticalSlotsForLocation(
      unitCriticalSlots,
      location,
    );

    // Look up equipment using multiple resolution strategies
    const { equipmentDef, resolvedId } = resolveEquipmentId(
      item.id,
      unitTechBase,
      unitTechBaseMode,
      locationCriticalSlots,
      undefined,
      item.slots,
    );

    if (equipmentDef) {
      // Log if we resolved through normalization/aliasing
      if (resolvedId !== item.id) {
        logger.debug(`Equipment ID resolved: "${item.id}" -> "${resolvedId}"`);
      }

      return {
        instanceId,
        ...mountedDefinitionFields(equipmentDef),
        location,
        slots: item.slots ? [...item.slots] : undefined,
        isRearMounted: item.isRearMounted ?? false,
        linkedAmmoId: item.linkedAmmo,
        isRemovable: item.isRemovable ?? true,
        isOmniPodMounted: item.isOmniPodMounted ?? false,
      };
    } else {
      // Not found - create placeholder with unknown equipment
      logger.warn(
        `Equipment not found in database: ${item.id} (tried: ${resolvedId})`,
      );
      return {
        instanceId,
        equipmentId: item.id,
        name: item.id, // Use ID as name fallback
        category: EquipmentCategory.MISC_EQUIPMENT, // Default to misc
        weight: 0, // Unknown weight
        criticalSlots: 1, // Assume 1 slot minimum
        heat: 0,
        techBase: unitTechBase, // Use unit's tech base
        location,
        slots: item.slots ? [...item.slots] : undefined,
        isRearMounted: item.isRearMounted ?? false,
        linkedAmmoId: item.linkedAmmo,
        isRemovable: item.isRemovable ?? true,
        isOmniPodMounted: item.isOmniPodMounted ?? false,
      };
    }
  });

  return restoreCriticalSlotEquipmentWithDiagnostics(
    serialized,
    mapped.map((item) => sizeRoboticControl(item, tonnage)),
    unitTechBase,
    unitTechBaseMode,
    unitCriticalSlots,
    tonnage,
    !summaryReliesOnCells(serialized),
    isOmni,
    systems,
  );
}

/**
 * Cells supply ammunition, bays and heat sinks only to a summary that relies
 * on them for placement: a located entry without slots, as in a catalog
 * summary, which omits those installations. An empty summary, unallocated
 * entries and explicitly placed entries rely on nothing; an editor document
 * places what it lists, so cells it writes back stay source cells.
 */
function summaryReliesOnCells(
  serialized: readonly ISerializedEquipmentInput[],
): boolean {
  return serialized.some(
    (item) =>
      item.slots === undefined && mapMechLocation(item.location) !== undefined,
  );
}

export function mapEquipment(
  ...args: Parameters<typeof mapEquipmentWithDiagnostics>
): IMountedEquipmentInstance[] {
  return mapEquipmentWithDiagnostics(...args).equipment;
}
