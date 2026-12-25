import type { ISerializedEquipmentInput } from '@/types/unit/UnitSerialization';

import { getEquipmentLookupService } from '@/services/equipment/EquipmentLookupService';
import { type MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EquipmentCategory } from '@/types/equipment';
import { type IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import {
  claimedSlotsFor,
  getSlotParts,
} from '@/utils/construction/slotOperations/parts';
import {
  spreadPlacement,
  spreadPlan,
} from '@/utils/construction/slotOperations/spreadAllocation';
import { createHeatSinkEquipmentList } from '@/utils/equipment/heatSinkEquipmentUtils';

import type { CriticalSlotSystemContext } from './criticalSlotRecognitionTypes';

import {
  type IResolvedCriticalSlot,
  serializedHeatSinkType,
} from './criticalSlotResolution';
import { mountedDefinitionFields } from './mountedDefinitionFields';
import {
  isSourcePhysicalWeapon,
  sourceWeaponIdentity as criticalEquipmentId,
  takeSourceWeaponSlots as takeMatchingSlots,
} from './sourceWeaponMounts';

export type ISerializedEquipmentPlacement = Pick<
  ISerializedEquipmentInput,
  | 'id'
  | 'isAmmo'
  | 'slots'
  | 'isRearMounted'
  | 'isRemovable'
  | 'isOmniPodMounted'
>;

export function claim(
  claimed: Set<number>,
  slots: readonly IResolvedCriticalSlot[],
): void {
  slots.forEach((slot) => claimed.add(slot.index));
}

/** Take every cell of the mount, in each of its locations. */
export function claimMount(
  claimed: Map<MechLocation, Set<number>>,
  mount: IMountedEquipmentInstance,
): IMountedEquipmentInstance {
  for (const part of getSlotParts(mount)) {
    const taken = claimedSlotsFor(claimed, part.location);
    part.slots.forEach((slot) => taken.add(slot));
  }
  return mount;
}

/**
 * A saved design lists a spread item at one location; its cells in the others
 * belong to the same mount (MtfFile.java:1053-1068 at MegaMek 48fcb2f64).
 * Undefined for any other item, and when a location has no cell of it. Talons
 * are recovered with the physical weapons.
 */
export function withSpreadCells(
  item: IMountedEquipmentInstance,
  resolved: ReadonlyMap<MechLocation, readonly IResolvedCriticalSlot[]>,
  claimed: ReadonlyMap<MechLocation, ReadonlySet<number>>,
  systems: CriticalSlotSystemContext | undefined,
): IMountedEquipmentInstance | undefined {
  const configuration = systems?.configuration;
  if (!item.location || !configuration) return undefined;
  if (isSourcePhysicalWeapon(item.equipmentId)) return undefined;
  const plan = spreadPlan(item.equipmentId, configuration);
  if (!plan) return undefined;
  const placement = spreadPlacement(plan, item.location, (location) => {
    const cells = resolved.get(location) ?? [];
    // The slots the save lists for this very mount are claimed already.
    const own = location === item.location ? item.slots : undefined;
    return takeMatchingSlots(
      own ? cells.filter(({ index }) => own.includes(index)) : cells,
      own ? new Set() : (claimed.get(location) ?? new Set()),
      item.equipmentId,
      plan.slotsEach,
    ).map((slot) => slot.index);
  });
  return (
    placement && {
      ...item,
      ...placement,
      criticalSlots: plan.criticalSlots,
    }
  );
}

/**
 * A mixed-tech list entry whose own id has no free crit slot takes the free
 * slots of its other-tech twin (er-medium-laser / clan-er-medium-laser) and
 * that slot's identity: MegaMek builds the mount from the crit token.
 */
export function takeTechTwinSlots(
  slots: readonly IResolvedCriticalSlot[],
  claimed: ReadonlySet<number>,
  equipmentId: string,
  entries: (count: number) => number,
): readonly IResolvedCriticalSlot[] {
  const twinId = equipmentId.startsWith('clan-')
    ? equipmentId.slice(5)
    : `clan-${equipmentId}`;
  const twinDef = slots.find(
    (slot) => slot.equipmentId === twinId,
  )?.equipmentDef;
  if (!twinDef) return [];
  const count = entries(twinDef.criticalSlots);
  const twin = takeMatchingSlots(slots, claimed, twinId, count);
  return twin.length === count ? twin : [];
}

export function restoreSerializedHeatSink(
  source: ISerializedEquipmentPlacement,
  item: IMountedEquipmentInstance,
): IMountedEquipmentInstance {
  const heatSinkType = serializedHeatSinkType(source.id, item.equipmentId);
  if (!heatSinkType) return item;

  const heatSink = createHeatSinkEquipmentList(heatSinkType, 1)[0];
  return heatSink
    ? {
        ...heatSink,
        // Keep the mount's own (content-derived) id; the fresh heat sink's is random.
        instanceId: item.instanceId,
        location: item.location,
        slots: item.slots,
        isRearMounted: item.isRearMounted,
        linkedAmmoId: item.linkedAmmoId,
        isRemovable: source.isRemovable ?? heatSink.isRemovable,
        isOmniPodMounted: item.isOmniPodMounted,
      }
    : item;
}

export function restoreSerializedCategory(
  source: ISerializedEquipmentPlacement,
  item: IMountedEquipmentInstance,
  resolvedByLocation: ReadonlyMap<
    MechLocation,
    readonly IResolvedCriticalSlot[]
  >,
  entries: (count: number) => number,
): IMountedEquipmentInstance {
  let isAmmo = source.isAmmo;
  const explicit = isAmmo !== undefined;
  if (isAmmo === undefined) {
    if (
      !item.location ||
      !source.slots?.length ||
      new Set(source.slots).size !== source.slots.length
    )
      return item;
    const locationSlots = resolvedByLocation.get(item.location);
    const ownSlots = source.slots.map((index) =>
      Number.isInteger(index) && index >= 0
        ? locationSlots?.[index]
        : undefined,
    );
    const first = ownSlots[0]?.equipmentDef;
    if (
      !first ||
      !ownSlots.every(
        (slot) =>
          slot?.equipmentDef &&
          criticalEquipmentId(slot.equipmentId ?? '') ===
            criticalEquipmentId(source.id) &&
          (slot.equipmentDef.category === EquipmentCategory.AMMUNITION) ===
            (first.category === EquipmentCategory.AMMUNITION),
      )
    )
      return item;
    isAmmo = first.category === EquipmentCategory.AMMUNITION;
  }
  const lookup = getEquipmentLookupService();
  // Saved IDs can carry opposite-tech ammo even on a pure-tech definition.
  // Only unresolved source aliases use the already resolved ID as a fallback.
  const identity = lookup.getById(source.id) ? source.id : item.equipmentId;
  const definition = lookup.getMountedById(identity, isAmmo);
  if (
    !definition ||
    (definition.category === EquipmentCategory.AMMUNITION) !== isAmmo
  ) {
    if (explicit)
      throw new Error(
        `Equipment ${source.id} has no ${isAmmo ? 'ammunition' : 'non-ammunition'} definition`,
      );
    return item;
  }
  if (!explicit && entries(definition.criticalSlots) !== source.slots?.length)
    return item;
  return { ...item, ...mountedDefinitionFields(definition) };
}
