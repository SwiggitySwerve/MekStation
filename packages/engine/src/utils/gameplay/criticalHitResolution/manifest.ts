import {
  type EngineType,
  getEngineSideTorsoSlots,
} from '@/types/construction/EngineType';
import { GyroType, getGyroDefinition } from '@/types/construction/GyroType';
import { ActuatorType } from '@/types/construction/MechConfigurationSystem';
import { getEngineCTSlots } from '@/utils/construction/engineCalculations';

import type {
  CombatLocation,
  CriticalSlotManifest,
  ICriticalSlotEntry,
} from './types';

/** Intact engine or gyro slots, numbered from `start`. */
const fixedSlots = (
  start: number,
  count: number,
  componentType: 'engine' | 'gyro',
): ICriticalSlotEntry[] =>
  Array.from({ length: Math.max(0, count) }, (_, i) => ({
    slotIndex: start + i,
    componentType,
    componentName: componentType === 'engine' ? 'Engine' : 'Gyro',
    destroyed: false,
  }));

/** Intact actuator slots from slot 0, in the order given. */
const actuatorSlots = (
  ...actuators: readonly ActuatorType[]
): ICriticalSlotEntry[] =>
  actuators.map((actuatorType, slotIndex) => ({
    slotIndex,
    componentType: 'actuator',
    componentName: actuatorType,
    destroyed: false,
    actuatorType,
  }));

/** Legacy fallback for engine-less fixtures: its side torsos are XL-shaped. */
export function buildDefaultCriticalSlotManifest(): CriticalSlotManifest {
  const arm = () =>
    actuatorSlots(
      ActuatorType.SHOULDER,
      ActuatorType.UPPER_ARM,
      ActuatorType.LOWER_ARM,
      ActuatorType.HAND,
    );
  const leg = () =>
    actuatorSlots(
      ActuatorType.HIP,
      ActuatorType.UPPER_LEG,
      ActuatorType.LOWER_LEG,
      ActuatorType.FOOT,
    );
  return {
    head: (
      [
        ['life_support', 'Life Support'],
        ['sensor', 'Sensors'],
        ['cockpit', 'Cockpit'],
        ['sensor', 'Sensors'],
        ['life_support', 'Life Support'],
      ] as const
    ).map(([componentType, componentName], slotIndex) => ({
      slotIndex,
      componentType,
      componentName,
      destroyed: false,
    })),
    center_torso: [...fixedSlots(0, 3, 'engine'), ...fixedSlots(3, 4, 'gyro')],
    left_torso: fixedSlots(0, 3, 'engine'),
    right_torso: fixedSlots(0, 3, 'engine'),
    left_arm: arm(),
    right_arm: arm(),
    left_leg: leg(),
    right_leg: leg(),
  };
}

interface IStructuralCriticalSlotOptions {
  readonly engineType: EngineType;
  readonly engineRating: number;
  readonly gyroType?: GyroType;
  readonly isSuperheavy?: boolean;
}

/**
 * Engine-aware fixed slots (L0-06): engine fills CT 0-2, the gyro follows,
 * remaining CT engine slots follow the gyro; only XL/Light/XXL engines occupy
 * side-torso slots. Head and limb actuators match the legacy default.
 */
export function buildStructuralCriticalSlotManifest(
  options: IStructuralCriticalSlotOptions,
): CriticalSlotManifest {
  const ctEngineSlots = getEngineCTSlots(
    options.engineRating,
    options.engineType,
  );
  const sideTorsoSlots = getEngineSideTorsoSlots(
    options.engineType,
    options.isSuperheavy,
  );
  const gyroSlots =
    getGyroDefinition(options.gyroType ?? GyroType.STANDARD)?.criticalSlots ??
    4;
  const lead = Math.min(3, ctEngineSlots);
  return {
    ...buildDefaultCriticalSlotManifest(),
    center_torso: [
      ...fixedSlots(0, lead, 'engine'),
      ...fixedSlots(lead, gyroSlots, 'gyro'),
      ...fixedSlots(lead + gyroSlots, ctEngineSlots - lead, 'engine'),
    ],
    left_torso: fixedSlots(0, sideTorsoSlots, 'engine'),
    right_torso: fixedSlots(0, sideTorsoSlots, 'engine'),
  };
}

export function buildCriticalSlotManifest(
  customSlots?: Partial<Record<string, readonly ICriticalSlotEntry[]>>,
  baseManifest?: CriticalSlotManifest,
): CriticalSlotManifest {
  const base = baseManifest ?? buildDefaultCriticalSlotManifest();
  if (!customSlots) return base;

  const result: Record<string, readonly ICriticalSlotEntry[]> = { ...base };
  for (const [location, slots] of Object.entries(customSlots)) {
    if (slots) {
      result[location] = slots;
    }
  }

  return result;
}

export function normalizeLocation(location: CombatLocation): string {
  switch (location) {
    case 'center_torso_rear':
      return 'center_torso';
    case 'left_torso_rear':
      return 'left_torso';
    case 'right_torso_rear':
      return 'right_torso';
    default:
      return location;
  }
}

/** The manifest with the slot a critical hit destroyed marked so. */
export function markCriticalSlotManifestEntryDestroyed(
  manifest: CriticalSlotManifest | undefined,
  payload: {
    readonly slotIndex: number;
    readonly destroyed: boolean;
  },
  location: string,
): CriticalSlotManifest | undefined {
  if (!manifest || !payload.destroyed) {
    return manifest;
  }

  const slots = manifest[location];
  if (!slots) {
    return manifest;
  }

  return {
    ...manifest,
    [location]: slots.map((slot) =>
      slot.slotIndex === payload.slotIndex
        ? { ...slot, destroyed: true }
        : slot,
    ),
  };
}
