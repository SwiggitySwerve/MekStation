import type { MutableRefObject } from 'react';

import type { AutoModeSettings } from '@/stores/useCustomizerStore';
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';

import { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import {
  type KeptCell,
  compactEquipmentSlots,
  fillUnhittableSlots,
  sortEquipmentBySize,
} from '@/utils/construction/slotOperations';

import type { EquipmentList } from './CriticalSlotsTab.slotActions';

import { wouldAssignmentsChange } from './CriticalSlotsTab.auto';

type AssignmentBatch = ReturnType<typeof fillUnhittableSlots>['assignments'];
type AssignmentResult = { readonly assignments: AssignmentBatch };
type BulkUpdateEquipmentLocations = (assignments: AssignmentBatch) => void;
type AutoRunningRef = MutableRefObject<boolean>;

interface AssignmentActionArgs {
  readonly readOnly: boolean;
  readonly equipment: EquipmentList;
  readonly engineType: EngineType;
  readonly engineRating: number;
  readonly gyroType: GyroType;
  readonly armActuators?: ArmActuatorConfig;
  readonly cockpitType?: string;
  readonly configuration?: MechConfiguration;
  readonly isOmni?: boolean;
  /** Source cells the editor only reads; nothing is placed on them. */
  readonly keptCells?: readonly KeptCell[];
  readonly bulkUpdateEquipmentLocations: BulkUpdateEquipmentLocations;
}

interface AutoFillArgs extends AssignmentActionArgs {
  readonly autoModeSettings: AutoModeSettings;
  readonly isAutoRunning: AutoRunningRef;
  readonly unallocatedUnhittableCount: number;
}

interface AutoOrganizeArgs extends AssignmentActionArgs {
  readonly autoModeSettings: AutoModeSettings;
  readonly isAutoRunning: AutoRunningRef;
}

function applyAssignments(
  result: AssignmentResult,
  bulkUpdateEquipmentLocations: BulkUpdateEquipmentLocations,
): void {
  if (result.assignments.length > 0) {
    bulkUpdateEquipmentLocations(result.assignments);
  }
}

export function runFillAction(args: AssignmentActionArgs): void {
  if (args.readOnly) return;
  applyAssignments(
    fillUnhittableSlots(
      args.equipment,
      args.engineType,
      args.engineRating,
      args.gyroType,
      args.configuration,
      args.armActuators,
      args.cockpitType,
      args.keptCells,
    ),
    args.bulkUpdateEquipmentLocations,
  );
}

type OrganizeArgs = Omit<
  AssignmentActionArgs,
  'readOnly' | 'bulkUpdateEquipmentLocations'
>;

function organize(
  operation: typeof sortEquipmentBySize,
  args: OrganizeArgs,
): AssignmentResult {
  return operation({
    ...args,
    configuration: args.configuration ?? MechConfiguration.BIPED,
    isOmni: args.isOmni ?? false,
  });
}

export function runCompactAction(args: AssignmentActionArgs): void {
  if (args.readOnly) return;
  applyAssignments(
    organize(compactEquipmentSlots, args),
    args.bulkUpdateEquipmentLocations,
  );
}

export function runSortAction(args: AssignmentActionArgs): void {
  if (args.readOnly) return;
  applyAssignments(
    organize(sortEquipmentBySize, args),
    args.bulkUpdateEquipmentLocations,
  );
}

export function scheduleAutoFillUnhittables({
  readOnly,
  equipment,
  engineType,
  engineRating,
  gyroType,
  armActuators,
  cockpitType,
  configuration,
  keptCells,
  bulkUpdateEquipmentLocations,
  autoModeSettings,
  isAutoRunning,
  unallocatedUnhittableCount,
}: AutoFillArgs): (() => void) | undefined {
  if (readOnly || isAutoRunning.current) return undefined;
  if (!autoModeSettings.autoFillUnhittables) return undefined;
  if (unallocatedUnhittableCount === 0) return undefined;

  isAutoRunning.current = true;
  const timer = setTimeout(() => {
    applyAssignments(
      fillUnhittableSlots(
        equipment,
        engineType,
        engineRating,
        gyroType,
        configuration,
        armActuators,
        cockpitType,
        keptCells,
      ),
      bulkUpdateEquipmentLocations,
    );
    isAutoRunning.current = false;
  }, 100);

  return () => {
    clearTimeout(timer);
    isAutoRunning.current = false;
  };
}

function chooseAutoOrganizeResult(
  { autoSort, autoCompact }: AutoModeSettings,
  args: OrganizeArgs,
): AssignmentResult | undefined {
  if (autoSort) return organize(sortEquipmentBySize, args);
  if (autoCompact) return organize(compactEquipmentSlots, args);
  return undefined;
}

function applyAutoOrganizeResult(
  result: AssignmentResult | undefined,
  equipment: EquipmentList,
  bulkUpdateEquipmentLocations: BulkUpdateEquipmentLocations,
): void {
  if (!result || result.assignments.length === 0) return;
  if (wouldAssignmentsChange(result.assignments, equipment)) {
    bulkUpdateEquipmentLocations(result.assignments);
  }
}

function hasPlacedEquipment(equipment: EquipmentList): boolean {
  return equipment.some((eq) => eq.location !== undefined);
}

export function scheduleAutoOrganizeEquipment({
  readOnly,
  equipment,
  engineType,
  engineRating,
  gyroType,
  armActuators,
  cockpitType,
  configuration,
  isOmni,
  keptCells,
  bulkUpdateEquipmentLocations,
  autoModeSettings,
  isAutoRunning,
}: AutoOrganizeArgs): (() => void) | undefined {
  if (readOnly || isAutoRunning.current) return undefined;
  if (!autoModeSettings.autoSort && !autoModeSettings.autoCompact) {
    return undefined;
  }
  if (!hasPlacedEquipment(equipment)) return undefined;

  isAutoRunning.current = true;
  const timer = setTimeout(() => {
    applyAutoOrganizeResult(
      chooseAutoOrganizeResult(autoModeSettings, {
        equipment,
        engineType,
        engineRating,
        gyroType,
        armActuators,
        cockpitType,
        configuration,
        isOmni,
        keptCells,
      }),
      equipment,
      bulkUpdateEquipmentLocations,
    );
    isAutoRunning.current = false;
  }, 50);

  return () => {
    clearTimeout(timer);
    isAutoRunning.current = false;
  };
}
