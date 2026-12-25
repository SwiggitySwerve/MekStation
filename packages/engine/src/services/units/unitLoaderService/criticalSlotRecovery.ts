import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { EquipmentCategory } from '@/types/equipment';
import {
  createMountedEquipment,
  type IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';
import { createCalculatedEquipment } from '@/unit-editor/unitEquipmentAddition';
import {
  getEquipmentCritEntries,
  isSuperHeavy,
} from '@/utils/construction/constructionRules/tonnage';
import {
  getSlotParts,
  representedCriticalSlots,
} from '@/utils/construction/slotOperations/parts';
import { TARGETING_COMPUTER_IDS } from '@/utils/equipment/equipmentConstants';
import { createHeatSinkEquipmentList } from '@/utils/equipment/heatSinkEquipmentUtils';
import { itemAt } from '@/utils/indexed';

import type { ICriticalSlotRecoveryInput } from './criticalSlotRecognitionTypes';

import {
  criticalSlotEquipmentRows,
  sourceOnlyCriticalSlotsOf,
} from './criticalSlotRecognition';
import { HEAT_SINK_TYPE_BY_ID } from './criticalSlotResolution';
import { recoverDistributedEnhancement } from './distributedEnhancementRecovery';
import { recoverFrameSlots } from './frameSlotRecovery';
import { recoveredMountInstanceId } from './mountInstanceId';
import { takeSourceWeaponSlots as takeMatchingSlots } from './sourceWeaponMounts';

export function criticalEntryCount(
  count: number,
  tonnage: number | undefined,
): number {
  return getEquipmentCritEntries(
    count,
    tonnage !== undefined && isSuperHeavy(tonnage),
  );
}

/** The sole recovery dispatcher. Recognition alone never admits recovery. */
export function recoverCriticalSlotEntries(
  input: ICriticalSlotRecoveryInput,
): readonly IMountedEquipmentInstance[] {
  const { entry, location } = input;
  const kind = entry.kind;
  const reservedSlots =
    input.reservedSlots ?? representedCriticalSlots(input.equipment);
  // The location's cells in the shape the slot matcher takes.
  const locationSlots = () =>
    input.locationEntries.map((cell) => ({
      ...cell,
      index: cell.slot,
      equipmentDef: cell.definition,
    }));
  switch (kind) {
    case 'ammunition':
    // MiscType.java:12413-12420 (48fcb2f64): one native LAM bay is a 1t mount.
    case 'bomb-bay':
    case 'heat-sink': {
      if (
        input.physicalOnly ||
        !entry.equipmentId ||
        reservedSlots.get(location)?.has(entry.slot)
      )
        return [];
      const reserved = reservedSlots.get(location) ?? new Set<number>();
      const slots = locationSlots();
      if (entry.kind === 'heat-sink') {
        const sinkType = HEAT_SINK_TYPE_BY_ID[entry.equipmentId];
        const base = sinkType
          ? createHeatSinkEquipmentList(sinkType, 1)[0]
          : undefined;
        if (!base) return [];
        const sink = {
          ...base,
          criticalSlots: criticalEntryCount(base.criticalSlots, input.tonnage),
        };
        const matching = takeMatchingSlots(
          slots,
          reserved,
          entry.equipmentId,
          sink.criticalSlots,
        );
        return matching.length === sink.criticalSlots
          ? [
              {
                ...sink,
                instanceId: recoveredMountInstanceId(sink.equipmentId, [
                  { location, slots: matching.map((cell) => cell.index) },
                ]),
                location,
                slots: matching.map((cell) => cell.index),
              },
            ]
          : [];
      }
      const definition = entry.definition;
      if (!definition || definition.criticalSlots <= 0) return [];
      const count = criticalEntryCount(definition.criticalSlots, input.tonnage);
      // Bomb bays are misc, not ammo: keep the established category join.
      const matching = takeMatchingSlots(
        slots,
        reserved,
        entry.equipmentId,
        count,
        definition.category === EquipmentCategory.AMMUNITION,
      );
      if (matching.length !== count) return [];
      const cells = matching.map((cell) => cell.index);
      return [
        definition,
        ...(entry.pairedDefinition ? [entry.pairedDefinition] : []),
      ].map((bin, copy) => ({
        ...createMountedEquipment(
          { ...bin, criticalSlots: count },
          recoveredMountInstanceId(bin.id, [{ location, slots: cells }], copy),
        ),
        location,
        slots: cells,
        isRearMounted: matching.some((cell) => cell.isRearMounted),
      }));
    }
    case 'weapon': {
      const mount = input.sourceWeapon;
      if (!mount || !entry.definition) return [];
      // Preserve invalid legacy reservations instead of inventing extra mounts.
      if (
        getSlotParts(mount).some((part) =>
          part.slots.some((index) =>
            reservedSlots.get(part.location)?.has(index),
          ),
        )
      )
        return [];
      const { summaryIds: _summaryIds, ...placement } = mount;
      return [
        {
          ...createMountedEquipment(
            entry.definition,
            recoveredMountInstanceId(entry.definition.id, getSlotParts(mount)),
          ),
          ...placement,
        },
      ];
    }
    // MtfFile.java:1049-1140 (48fcb2f64): one mount per complete native group,
    // its identity from the resolved token. Mass/criticals come from the
    // definition, or the existing variable owner (targeting computer).
    case 'case':
    case 'electronics': {
      const row = entry.equipmentId
        ? criticalSlotEquipmentRows.get(entry.equipmentId)
        : undefined;
      if (!row || !entry.equipmentId || !entry.definition || entry.represented)
        return [];
      const reserved = new Set(reservedSlots.get(location));
      for (const cell of input.locationEntries)
        if (cell.represented) reserved.add(cell.slot);
      if (reserved.has(entry.slot)) return [];
      const definition = row.mountAs
        ? getEquipmentLookupService().getById(row.mountAs)
        : entry.definition;
      if (!definition) return [];
      const sized = createCalculatedEquipment(definition, definition.id, {
        tonnage: input.tonnage ?? 0,
        equipment: [...input.equipment],
      });
      const count = criticalEntryCount(sized.criticalSlots, input.tonnage);
      if (count <= 0) return [];
      // MtfFile.java:1076-1084 (48fcb2f64): one targeting computer per type per
      // unit; Java attaches every later TC cell, in any location, to it. PR-D1
      // recovers it only when the unit's cells total the owner's criticals and
      // the grouping below finds all of them in this location. Cells in several
      // locations, more cells than computed, or a superheavy mismatch are
      // deliberately left in the residual (no canonical unit; never mints an
      // extra TC); Java would recover one shared TC.
      if (TARGETING_COMPUTER_IDS.includes(sized.equipmentId)) {
        const unitCells = input.unitEntries.filter(
          (cell) => cell.equipmentId === entry.equipmentId,
        );
        if (
          input.equipment.some(
            (item) => item.equipmentId === sized.equipmentId,
          ) ||
          unitCells.length !== count ||
          unitCells.some((cell) => cell.represented || reserved.has(cell.slot))
        )
          return [];
      }
      const matching = takeMatchingSlots(
        locationSlots(),
        reserved,
        entry.equipmentId,
        count,
      );
      if (matching.length !== count || itemAt(matching, 0).index !== entry.slot)
        return [];
      const slots = matching.map((cell) => cell.index);
      return [
        {
          ...sized,
          instanceId: recoveredMountInstanceId(sized.equipmentId, [
            { location, slots },
          ]),
          criticalSlots: count,
          location,
          slots,
          isRearMounted: matching.some((cell) => cell.isRearMounted),
        },
      ];
    }
    case 'armor-marker':
    case 'structure-marker':
      return recoverFrameSlots(
        input,
        (cells) =>
          sourceOnlyCriticalSlotsOf(cells, input).length === cells.length,
      );
    case 'mobility':
      return recoverDistributedEnhancement(input);
    case 'unclassified':
      return [];
  }
  const unhandled: never = kind;
  throw new Error('Unhandled critical-entry kind: ' + unhandled);
}
