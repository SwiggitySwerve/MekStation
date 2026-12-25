import type {
  ICriticalSlotPart,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';

import { MechConfiguration, MechLocation } from '@/types/construction';
import { isValidLocationForEquipment } from '@/types/equipment/EquipmentPlacement';
import {
  spreadPlacement,
  spreadPlan,
} from '@/utils/construction/slotOperations/spreadAllocation';
import { findContiguousSlotStarts } from '@/utils/construction/slotOperations/topology';

import type { LocationData } from '../critical-slots';

export type EquipmentList = readonly IMountedEquipmentInstance[];
type GetLocationData = (location: MechLocation) => LocationData;
type UpdateEquipmentLocation = (
  equipmentId: string,
  location: MechLocation,
  slots: readonly number[],
  splitSlots?: ICriticalSlotPart,
  spreadSlots?: readonly ICriticalSlotPart[],
) => void;
type ClearEquipmentLocation = (equipmentId: string) => void;

interface AssignableSlotArgs {
  readonly selectedEquipment: IMountedEquipmentInstance | null;
  readonly readOnly: boolean;
  readonly location: MechLocation;
  readonly getLocationData: GetLocationData;
  readonly configuration?: MechConfiguration;
}

interface SlotClickActionArgs {
  readonly readOnly: boolean;
  readonly selectedEquipment: IMountedEquipmentInstance | null;
  readonly location: MechLocation;
  readonly slotIndex: number;
  readonly getLocationData: GetLocationData;
  readonly getAssignableSlots: (location: MechLocation) => number[];
  readonly configuration?: MechConfiguration;
  readonly updateEquipmentLocation: UpdateEquipmentLocation;
  readonly onSelectEquipment?: (id: string | null) => void;
}

interface EquipmentDropActionArgs {
  readonly readOnly: boolean;
  readonly equipment: EquipmentList;
  readonly location: MechLocation;
  readonly slotIndex: number;
  readonly equipmentId: string;
  readonly configuration?: MechConfiguration;
  readonly getLocationData: GetLocationData;
  readonly updateEquipmentLocation: UpdateEquipmentLocation;
  readonly onSelectEquipment?: (id: string | null) => void;
}

interface EquipmentRemoveActionArgs {
  readonly readOnly: boolean;
  readonly location: MechLocation;
  readonly slotIndex: number;
  readonly getLocationData: GetLocationData;
  readonly clearEquipmentLocation: ClearEquipmentLocation;
}

export function findEquipmentByInstanceId(
  equipment: EquipmentList,
  equipmentId: string | null | undefined,
): IMountedEquipmentInstance | null {
  if (!equipmentId) return null;
  return equipment.find((item) => item.instanceId === equipmentId) ?? null;
}

function buildSlotIndexes(slotIndex: number, slotsNeeded: number): number[] {
  return Array.from({ length: slotsNeeded }, (_, index) => slotIndex + index);
}

function emptySlotsOf(locData: LocationData): number[] {
  return locData.slots
    .filter((slot) => slot.type === 'empty')
    .map((slot) => slot.index);
}

/**
 * The item placed at this slot. One that spreads over several locations takes
 * the first free slots of the others; undefined when any of them is full.
 */
function placementAt(
  item: IMountedEquipmentInstance,
  location: MechLocation,
  slotIndex: number,
  getLocationData: GetLocationData,
  configuration = MechConfiguration.BIPED,
):
  | {
      readonly slots: readonly number[];
      readonly spreadSlots?: readonly ICriticalSlotPart[];
    }
  | undefined {
  const plan = spreadPlan(item.equipmentId, configuration);
  const size = plan?.slotsEach ?? item.criticalSlots;
  const runAt = (part: MechLocation, wanted?: number) => {
    const starts = findContiguousSlotStarts(
      emptySlotsOf(getLocationData(part)),
      size,
    );
    const start = wanted === undefined ? starts[0] : wanted;
    return start !== undefined && starts.includes(start)
      ? buildSlotIndexes(start, size)
      : undefined;
  };
  if (plan)
    return spreadPlacement(plan, location, (part) =>
      runAt(part, part === location ? slotIndex : undefined),
    );
  const slots = runAt(location, slotIndex);
  return slots && { slots };
}

export function buildAssignableSlots({
  selectedEquipment,
  readOnly,
  location,
  getLocationData,
  configuration,
}: AssignableSlotArgs): number[] {
  if (!selectedEquipment || readOnly) return [];
  if (!isValidLocationForEquipment(selectedEquipment.equipmentId, location)) {
    return [];
  }

  return emptySlotsOf(getLocationData(location)).filter((slotIndex) =>
    placementAt(
      selectedEquipment,
      location,
      slotIndex,
      getLocationData,
      configuration,
    ),
  );
}

function selectClickedEquipment(
  clickedEquipmentId: string,
  selectedEquipment: IMountedEquipmentInstance | null,
  onSelectEquipment?: (id: string | null) => void,
): void {
  const nextSelection =
    selectedEquipment?.instanceId === clickedEquipmentId
      ? null
      : clickedEquipmentId;
  onSelectEquipment?.(nextSelection);
}

export function handleSlotClickAction({
  readOnly,
  selectedEquipment,
  location,
  slotIndex,
  getLocationData,
  getAssignableSlots,
  configuration,
  updateEquipmentLocation,
  onSelectEquipment,
}: SlotClickActionArgs): void {
  if (readOnly) return;

  const locData = getLocationData(location);
  const clickedSlot = locData.slots.find((slot) => slot.index === slotIndex);

  if (clickedSlot?.type === 'equipment' && clickedSlot.equipmentId) {
    selectClickedEquipment(
      clickedSlot.equipmentId,
      selectedEquipment,
      onSelectEquipment,
    );
    return;
  }

  if (!selectedEquipment || clickedSlot?.type !== 'empty') return;
  if (!getAssignableSlots(location).includes(slotIndex)) return;

  const placement = placementAt(
    selectedEquipment,
    location,
    slotIndex,
    getLocationData,
    configuration,
  );
  if (!placement) return;
  updateEquipmentLocation(
    selectedEquipment.instanceId,
    location,
    placement.slots,
    undefined,
    placement.spreadSlots,
  );
  onSelectEquipment?.(null);
}

export function handleEquipmentDropAction({
  readOnly,
  equipment,
  location,
  slotIndex,
  equipmentId,
  getLocationData,
  configuration,
  updateEquipmentLocation,
  onSelectEquipment,
}: EquipmentDropActionArgs): void {
  if (readOnly) return;

  const eq = findEquipmentByInstanceId(equipment, equipmentId);
  if (!eq) return;
  if (!isValidLocationForEquipment(eq.equipmentId, location)) return;

  const placement = placementAt(
    eq,
    location,
    slotIndex,
    getLocationData,
    configuration,
  );
  if (!placement) return;
  updateEquipmentLocation(
    equipmentId,
    location,
    placement.slots,
    undefined,
    placement.spreadSlots,
  );
  onSelectEquipment?.(null);
}

export function handleEquipmentRemoveAction({
  readOnly,
  location,
  slotIndex,
  getLocationData,
  clearEquipmentLocation,
}: EquipmentRemoveActionArgs): void {
  if (readOnly) return;

  const locData = getLocationData(location);
  const slot = locData.slots.find((item) => item.index === slotIndex);
  if (!slot || slot.type !== 'equipment' || !slot.equipmentId) return;

  clearEquipmentLocation(slot.equipmentId);
  if (slot.secondary?.equipmentId)
    clearEquipmentLocation(slot.secondary.equipmentId);
}
