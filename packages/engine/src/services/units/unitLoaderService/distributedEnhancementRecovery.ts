/**
 * Distributed movement-enhancement recovery from complete critical cells.
 *
 * Pinned MegaMek 48fcb2f64: `MiscType.java:10035-10049` defines Triple
 * Strength Myomer as six spreadable criticals; `MtfFile.java:1053-1066`
 * attaches every cell of a spreadable type to one shared mount, so the cells
 * alone install the system; `TestMek.java:873-876,914-919` allows one myomer
 * type per unit. The editor represents that system as its enhancement plus the
 * one-slot mounts `createEnhancementEquipmentList` returns.
 */
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBase } from '@/types/enums/TechBase';
import { isSuperHeavy } from '@/utils/construction/constructionRules/tonnage';
import {
  createEnhancementEquipmentList,
  getEnhancementEquipmentId,
} from '@/utils/equipment/enhancementEquipmentUtils';
import { ENHANCEMENT_EQUIPMENT_IDS } from '@/utils/equipment/equipmentConstants';
import { itemAt } from '@/utils/indexed';

import type {
  ICriticalSlotRecognitionInput,
  ICriticalSlotRecoveryInput,
  IRecognizedCriticalEntry,
} from './criticalSlotRecognitionTypes';

import { recoveredMountInstanceId } from './mountInstanceId';

/** The one movement enhancement the editor places as a distributed system. */
const DISTRIBUTED_ENHANCEMENT = MovementEnhancementType.TSM;

const MASC_IDS: ReadonlySet<string | undefined> = new Set(
  [TechBase.INNER_SPHERE, TechBase.CLAN].map((techBase) =>
    getEnhancementEquipmentId(MovementEnhancementType.MASC, techBase),
  ),
);

function distributedMountsForCells(
  cells: readonly IRecognizedCriticalEntry[],
  tonnage: number,
  unitTechBase: ICriticalSlotRecognitionInput['unitTechBase'],
) {
  if (cells.some((cell) => cell.isRearMounted || cell.isOmniPodMounted))
    return [];
  // Triple Strength Myomer sizing reads tonnage only.
  const mounts = createEnhancementEquipmentList(
    DISTRIBUTED_ENHANCEMENT,
    tonnage,
    unitTechBase,
    0,
  );
  return cells.length === mounts.length ? mounts : [];
}

function hasInstalledEnhancement(
  input: ICriticalSlotRecognitionInput,
): boolean {
  return input.equipment.some((item) =>
    ENHANCEMENT_EQUIPMENT_IDS.includes(item.equipmentId),
  );
}

/**
 * A listed, explicitly placed mount of the distributed system (the editor's
 * own save) takes the owner's per-mount size, not the whole system's
 * catalog criticals, so a reopen equals the first open.
 */
export function sizeListedDistributedEnhancement(
  item: IMountedEquipmentInstance,
  tonnage: number | undefined,
  unitTechBase: ICriticalSlotRecoveryInput['unitTechBase'],
): IMountedEquipmentInstance {
  if (
    tonnage === undefined ||
    !item.slots?.length ||
    item.equipmentId !==
      getEnhancementEquipmentId(DISTRIBUTED_ENHANCEMENT, unitTechBase)
  )
    return item;
  const [mount] = createEnhancementEquipmentList(
    DISTRIBUTED_ENHANCEMENT,
    tonnage,
    unitTechBase,
    0,
  );
  return mount && item.slots.length === mount.criticalSlots
    ? { ...item, criticalSlots: mount.criticalSlots, weight: mount.weight }
    : item;
}

/**
 * One mount per cell when the unit's cells of the system's id are exactly the
 * owner's count. Incomplete, surplus or marked cells, a conflicting movement
 * summary, another enhancement and superheavy entries stay in the residual.
 */
export function recoverDistributedEnhancement(
  input: ICriticalSlotRecoveryInput,
): readonly IMountedEquipmentInstance[] {
  const { entry, tonnage, unitTechBase } = input;
  const equipmentId = getEnhancementEquipmentId(
    DISTRIBUTED_ENHANCEMENT,
    unitTechBase,
  );
  if (entry.equipmentId !== equipmentId || tonnage === undefined) return [];
  // Superheavy entries hold two criticals (Mek.java:3484-3492); the editor's
  // one-slot mounts cannot represent that.
  if (isSuperHeavy(tonnage)) return [];
  const summary = input.systems?.enhancement;
  if (summary && summary !== DISTRIBUTED_ENHANCEMENT) return [];
  // The editor holds one enhancement; installed or listed ones keep theirs.
  if (
    hasInstalledEnhancement(input) ||
    input.unitEntries.some(
      (cell) => cell.kind === 'mobility' && cell.equipmentId !== equipmentId,
    )
  )
    return [];
  const cells = input.unitEntries.filter(
    (cell) => cell.equipmentId === equipmentId,
  );
  const mounts = distributedMountsForCells(cells, tonnage, unitTechBase);
  if (
    cells.some(
      (cell) =>
        cell.represented ||
        input.reservedSlots?.get(cell.location)?.has(cell.slot),
    )
  )
    return [];
  return mounts.map((mount, index) => {
    const { location, slot } = itemAt(cells, index);
    return {
      ...mount,
      instanceId: recoveredMountInstanceId(mount.equipmentId, [
        { location, slots: [slot] },
      ]),
      location,
      slots: [slot],
    };
  });
}

// Movement cells describe an installation together. Never preserve a
// fraction of a distributed enhancement or duplicate an editor mount.
export function isPreservableMobility(
  mobility: readonly IRecognizedCriticalEntry[],
  input: ICriticalSlotRecognitionInput,
): boolean {
  if (mobility.length === 0) return true;
  const { tonnage, unitTechBase } = input;
  const tsmId = getEnhancementEquipmentId(
    DISTRIBUTED_ENHANCEMENT,
    unitTechBase,
  );
  const tsm = mobility.filter((cell) => cell.equipmentId === tsmId);
  if (
    tonnage === undefined ||
    isSuperHeavy(tonnage) ||
    input.systems?.enhancement ||
    hasInstalledEnhancement(input)
  )
    return false;
  const supercharger = getEnhancementEquipmentId(
    MovementEnhancementType.SUPERCHARGER,
    unitTechBase,
  );
  if (tsm.length === 0) {
    // One MASC of either tech base: a mixed mech's CLMASC is Clan MASC
    // (MiscType.java:2161-2171, Entity.java:18952-18980 at 48fcb2f64).
    const masc = mobility.find(
      (cell) => cell.equipmentId !== supercharger,
    )?.equipmentId;
    return (
      mobility.every(
        (cell) => cell.equipmentId === itemAt(mobility, 0).equipmentId,
      ) ||
      (MASC_IDS.has(masc) &&
        mobility.every(
          (cell) =>
            cell.equipmentId === masc || cell.equipmentId === supercharger,
        ))
    );
  }
  const companions = mobility.filter((cell) => cell.equipmentId !== tsmId);
  return (
    companions.length > 0 &&
    companions.every((cell) => cell.equipmentId === supercharger) &&
    distributedMountsForCells(tsm, tonnage, unitTechBase).length > 0
  );
}
