/**
 * Unit Loader Service - Equipment Mapping
 *
 * Functions for mapping equipment arrays from serialized units to mounted equipment instances.
 */

import type { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { ISerializedEquipmentInput } from '@/types/unit/UnitSerialization';

import { EquipmentCategory } from '@/types/equipment';
import { fitSpreadItem } from '@/utils/construction/slotOperations/spreadAllocation';
import { sizeByUnitTonnage } from '@/utils/construction/unitTonnageMount';
import { frameSlotTemplate } from '@/utils/equipment/frameSlots';
import { logger } from '@/utils/logger';

import { mapMechLocation } from './componentMappers';
import {
  restoreCriticalSlotEquipmentWithDiagnostics,
  type ICriticalSlotEquipmentResult,
} from './criticalSlotEquipment';
import { getCriticalSlotsForLocation } from './criticalSlotGrid';
import {
  type CriticalSlotSystemContext,
  type UnitCriticalSlots,
} from './criticalSlotRecognitionTypes';
import { serializedHeatSinkType } from './criticalSlotResolution';
import {
  getMountedEquipmentSourceToken,
  parseCriticalSlotToken,
  resolveEquipmentId,
} from './equipmentResolution';
import { mountedDefinitionFields } from './mountedDefinitionFields';
import { createSourceMountIdAllocator } from './mountInstanceId';

export interface IMapEquipmentOptions {
  /**
   * Skip unresolved summary-only entries (`slots === undefined` with a
   * location) when mapping a native MTF document with critical slots
   * (`MtfFile.java:803-810,1883-1885` skips the `Weapons:` summary section).
   */
  readonly ignoreUnresolvedSummary?: boolean;
  /** The cells hold the whole load: a native MTF file or a catalog unit. */
  readonly cellsAreSource?: boolean;
}

export interface IMapEquipmentResult extends ICriticalSlotEquipmentResult {
  /** Unresolved non-summary equipment IDs that fell back to placeholders. */
  readonly unresolvedEquipmentIds?: readonly string[];
}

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
  options?: IMapEquipmentOptions,
): IMapEquipmentResult {
  const serialized = equipment ?? [];

  const nextMountId = createSourceMountIdAllocator();
  const keptSerialized: ISerializedEquipmentInput[] = [];
  const mapped: IMountedEquipmentInstance[] = [];
  const unresolvedEquipmentIds: string[] = [];

  for (const item of serialized) {
    const location = mapMechLocation(item.location);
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
      const instanceId = nextMountId(location, item.id);
      // Log if we resolved through normalization/aliasing
      if (resolvedId !== item.id) {
        logger.debug(`Equipment ID resolved: "${item.id}" -> "${resolvedId}"`);
      }

      keptSerialized.push(item);
      const mount = mountedDefinitionFields(equipmentDef);
      // Some saves omit facing on an already placed mount. Only its own
      // matching cells can recover it (MtfFile.java:1014-1021,1052 at
      // 48fcb2f64). An unplaced summary gets its facing during placement.
      const isRearMounted =
        item.isRearMounted ??
        (mount.category !== EquipmentCategory.AMMUNITION &&
          mount.criticalSlots > 0 &&
          item.slots?.some((slot) => {
            const cell = locationCriticalSlots?.[slot];
            return (
              cell &&
              parseCriticalSlotToken(cell).isRearMounted &&
              getMountedEquipmentSourceToken(
                mount,
                cell,
                unitTechBase,
                unitTechBaseMode,
              )
            );
          }) === true);
      mapped.push({
        instanceId,
        ...mount,
        location,
        slots: item.slots ? [...item.slots] : undefined,
        isRearMounted,
        linkedAmmoId: item.linkedAmmo,
        isRemovable: item.isRemovable ?? true,
        isOmniPodMounted: item.isOmniPodMounted ?? false,
      });
    } else if (
      options?.ignoreUnresolvedSummary &&
      unitCriticalSlots !== undefined &&
      item.slots === undefined &&
      location !== undefined
    ) {
      // MtfFile.java:803-810,1883-1885 skips the Weapons: summary section;
      // critical slots and nocrit: are the authoritative mount/failure sites.
      logger.debug(
        `Skipping unresolved MTF Weapons summary entry: ${item.id} (tried: ${resolvedId})`,
      );
    } else {
      const instanceId = nextMountId(location, item.id);
      // The slot restorer supplies configuration heat sinks and the slots of
      // the armor and structure type below, including their real mass and
      // critical count. Keep the placement for that pass.
      if (!serializedHeatSinkType(item.id) && !frameSlotTemplate(item.id)) {
        logger.warn(
          `Equipment not found in database: ${item.id} (tried: ${resolvedId})`,
        );
        unresolvedEquipmentIds.push(item.id);
      }
      keptSerialized.push(item);
      mapped.push({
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
      });
    }
  }

  const restored = restoreCriticalSlotEquipmentWithDiagnostics(
    keptSerialized,
    mapped,
    unitTechBase,
    unitTechBaseMode,
    unitCriticalSlots,
    tonnage,
    !options?.cellsAreSource && !summaryReliesOnCells(keptSerialized),
    isOmni,
    systems,
  );
  // Restoring gives a placed item its catalog weight, so size it afterwards.
  const sized = {
    ...restored,
    equipment: restored.equipment.map((item) => {
      const mount = sizeByUnitTonnage(item, tonnage);
      return mount.location || !systems?.configuration
        ? mount
        : fitSpreadItem(mount, systems.configuration);
    }),
  };
  return unresolvedEquipmentIds.length > 0
    ? { ...sized, unresolvedEquipmentIds }
    : sized;
}

/**
 * Cells supply ammunition, bays and heat sinks only to a summary that relies
 * on them for placement: a located entry without slots, as in a catalog
 * summary, which omits those installations. An empty summary, unallocated
 * entries and explicitly placed entries rely on nothing; an editor document
 * places what it lists, so cells it writes back stay source cells. A native
 * MTF file has its whole load in the cells (`cellsAreSource`).
 */
function summaryReliesOnCells(
  serialized: readonly ISerializedEquipmentInput[],
): boolean {
  return serialized.some(
    (item) =>
      item.slots === undefined && mapMechLocation(item.location) !== undefined,
  );
}
