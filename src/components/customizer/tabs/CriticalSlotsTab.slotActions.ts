import type {
  ICriticalSlotPart,
  IMountedEquipmentInstance,
} from '@/types/equipment/MountedEquipment';

import { MechConfiguration, MechLocation } from '@/types/construction';
import { isOpenTo } from '@/utils/construction/slotOperations/splitAllocation';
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
  if (!isOpenTo(selectedEquipment, location)) return [];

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

/** Place a mount at the slot when it fits there, then clear the selection. */
function commitPlacement(
  mount: IMountedEquipmentInstance,
  {
    location,
    slotIndex,
    getLocationData,
    configuration,
    updateEquipmentLocation,
    onSelectEquipment,
  }: Omit<EquipmentDropActionArgs, 'readOnly' | 'equipment' | 'equipmentId'>,
): void {
  const placement = placementAt(
    mount,
    location,
    slotIndex,
    getLocationData,
    configuration,
  );
  if (!placement) return;
  updateEquipmentLocation(
    mount.instanceId,
    location,
    placement.slots,
    undefined,
    placement.spreadSlots,
  );
  onSelectEquipment?.(null);
}

export function handleSlotClickAction(args: SlotClickActionArgs): void {
  const {
    readOnly,
    selectedEquipment,
    location,
    slotIndex,
    getLocationData,
    getAssignableSlots,
    onSelectEquipment,
  } = args;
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

  commitPlacement(selectedEquipment, args);
}

export function handleEquipmentDropAction(args: EquipmentDropActionArgs): void {
  const { readOnly, equipment, location, equipmentId } = args;
  if (readOnly) return;

  const eq = findEquipmentByInstanceId(equipment, equipmentId);
  if (!eq) return;
  if (!isOpenTo(eq, location)) return;

  commitPlacement(eq, args);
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
