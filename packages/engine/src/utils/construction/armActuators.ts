import type { MechLocation } from '@/types/construction';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';

import { canChangeEquipmentMount } from './equipmentMutationPolicy';
import { getSlotParts } from './slotOperations/parts';
import {
  getFixedLimbSlotNames,
  type ArmActuatorConfig,
} from './slotOperations/topology';

export type ArmLocation = MechLocation.LEFT_ARM | MechLocation.RIGHT_ARM;
export type ArmActuatorPart = 'lowerArm' | 'hand';

export type ArmActuatorChange =
  | {
      readonly armActuators: ArmActuatorConfig;
      readonly equipment: readonly IMountedEquipmentInstance[];
    }
  | { readonly refusal: string };

/**
 * Removes or restores an arm actuator. A hand hangs from the lower arm, so
 * removing the lower arm removes the hand and restoring the hand restores the
 * lower arm. Equipment in a restored cell loses its place, as when an engine
 * or gyro claims a cell; fixed OmniMech equipment there refuses the change.
 */
export function changeArmActuator(
  state: {
    readonly armActuators?: ArmActuatorConfig;
    readonly equipment: readonly IMountedEquipmentInstance[];
    readonly isOmni: boolean;
  },
  location: ArmLocation,
  part: ArmActuatorPart,
  installed: boolean,
): ArmActuatorChange {
  const current = state.armActuators?.[location] ?? {
    lowerArm: true,
    hand: true,
  };
  const next =
    part === 'hand'
      ? { lowerArm: installed || current.lowerArm, hand: installed }
      : { lowerArm: installed, hand: installed && current.hand };
  const armActuators = { ...state.armActuators, [location]: next };
  const claimed = getFixedLimbSlotNames(location, armActuators);
  const displaced = new Set<string>();
  for (const item of state.equipment) {
    const cell = getSlotParts(item)
      .filter((placed) => placed.location === location)
      .flatMap((placed) => placed.slots)
      .find((slot) => claimed.has(slot));
    if (cell === undefined) continue;
    if (!canChangeEquipmentMount(state.isOmni, item))
      return {
        refusal: `${item.name} is fixed equipment in the ${claimed.get(cell)} cell, so the ${claimed.get(cell)} cannot be restored.`,
      };
    displaced.add(item.instanceId);
  }
  return {
    armActuators,
    equipment: state.equipment.map((item) =>
      displaced.has(item.instanceId)
        ? {
            ...item,
            location: undefined,
            slots: undefined,
            splitSlots: undefined,
            spreadSlots: undefined,
          }
        : item,
    ),
  };
}
