import {
  type CombatLocation,
  getFrontCombatLocation,
  isRearCombatLocation,
} from '@/types/gameplay';
import { torsoStructureMirror } from '@/types/gameplay/CombatLocationHelpers';

import type { ICriticalRollTarget } from '../criticalHitResolution/criticalRollModifier';
import type { IUnitDamageState, RearArmorLocation } from './types';

import { getArmForSideTorso } from '../torsoLoss';

export function isLocationDestroyed(
  state: IUnitDamageState,
  location: CombatLocation,
): boolean {
  return state.destroyedLocations.includes(location);
}

function addDestroyedLocation(
  destroyedLocations: readonly CombatLocation[],
  location: CombatLocation,
): readonly CombatLocation[] {
  if (destroyedLocations.includes(location)) {
    return destroyedLocations;
  }

  return [...destroyedLocations, location];
}

/**
 * The state after this location was destroyed. A torso goes with the armor of
 * both arcs, and a side torso with its arm (`torsoLoss.ts`).
 */
export function withDestroyedLocation<
  T extends Pick<
    IUnitDamageState,
    'armor' | 'rearArmor' | 'structure' | 'destroyedLocations'
  >,
>(state: T, location: CombatLocation): T {
  const front = getFrontCombatLocation(location);
  const rear = torsoStructureMirror(front) as CombatLocation | undefined;
  const arm = getArmForSideTorso(location);
  const newArm = arm && !state.destroyedLocations.includes(arm) ? arm : null;
  return {
    ...state,
    armor: {
      ...state.armor,
      ...(rear && { [front]: 0 }),
      ...(newArm && { [newArm]: 0 }),
    },
    rearArmor: rear ? { ...state.rearArmor, [front]: 0 } : state.rearArmor,
    structure: { ...state.structure, ...(newArm && { [newArm]: 0 }) },
    destroyedLocations: [location, front, rear, newArm]
      .filter((lost) => !!lost)
      .reduce(addDestroyedLocation, state.destroyedLocations),
  };
}

export function getRearArmorLocation(
  location: CombatLocation,
): RearArmorLocation | null {
  if (!isRearCombatLocation(location)) {
    return null;
  }

  return getFrontCombatLocation(location) as RearArmorLocation;
}

/** The unit as a critical roll reads it, with each torso's rear armor. */
export function criticalRollTargetOf(
  state: IUnitDamageState,
): ICriticalRollTarget {
  const { rearArmor } = state;
  return {
    unitQuirks: state.unitQuirks,
    hasIndustrialStructure: state.hasIndustrialStructure,
    structureTypeByLocation: state.structureTypeByLocation,
    armorTypeByLocation: state.armorTypeByLocation,
    structure: state.structure,
    armor: {
      ...state.armor,
      center_torso_rear: rearArmor.center_torso,
      left_torso_rear: rearArmor.left_torso,
      right_torso_rear: rearArmor.right_torso,
    },
  };
}
