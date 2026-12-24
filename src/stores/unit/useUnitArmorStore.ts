/**
 * Unit Armor Store Slice
 *
 * Armor allocation actions for the unit store.
 * Manages armor tonnage, per-location allocation, auto-allocation, and maximize/clear.
 */

import type { IArmorAllocation } from '@/types/construction/ArmorAllocation';
import type { UnitState, UnitStore } from '@/unit-editor/unitState';

import { calculateArmorTonnage } from '@/services/units/unitLoaderService/armorCalculations';
import { createEmptyArmorAllocation } from '@/types/construction/ArmorAllocation';
import { getUniformArmorMassType } from '@/types/construction/ArmorType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import {
  calculateArmorPoints,
  calculateArmorWeight,
  getMaxArmorForLocation,
  getMaxTotalArmor,
  calculateOptimalArmorAllocation,
} from '@/utils/construction/armorCalculations';
import { fitArmorToStructure } from '@/utils/construction/frankenMek';
import { resolveEffectiveBattleMechArmorType } from '@/utils/validation/mechArmorValidation';

import type { UnitSliceGetFn, UnitSliceSetFn } from './unitSliceTypes';

function retainedSourceArmorType(
  state: Pick<UnitState, 'armorType' | 'bvContext'>,
): string | undefined {
  const { armorType, bvContext } = state;
  return armorType === bvContext?.types.armorType
    ? bvContext.source.armor?.type
    : undefined;
}

export function selectArmorMassType(
  state: Pick<UnitState, 'armorType' | 'bvContext'>,
): UnitState['armorType'] {
  return getUniformArmorMassType(
    state.armorType,
    retainedSourceArmorType(state),
  );
}

/** Single-owner patchwork check delegated to `resolveEffectiveBattleMechArmorType`. */
function isPatchworkMechArmor(
  state: Pick<UnitState, 'armorType' | 'bvContext'>,
): boolean {
  return resolveEffectiveBattleMechArmorType(
    state.armorType,
    retainedSourceArmorType(state),
  ).isPatchwork;
}

/** Single-owner patchwork tonnage delegated to `calculateArmorTonnage` (`TestEntity.java:600-616`). */
function resolvePatchworkMechArmorTonnage(
  state: Pick<UnitState, 'armorType' | 'configuration' | 'bvContext'>,
  allocation: IArmorAllocation,
): number {
  const retainedSource =
    state.armorType === state.bvContext?.types.armorType
      ? state.bvContext.source
      : undefined;
  return calculateArmorTonnage(
    allocation,
    state.armorType,
    state.configuration,
    retainedSource?.armor,
    retainedSource?.criticalSlots,
  );
}

/** The armor brought within each location's structure after a FrankenMek
 * edit, with patchwork's derived tonnage. */
export function fitArmorPatch(
  state: UnitStore,
  next: Pick<UnitState, 'tonnage' | 'configuration' | 'frankenStructure'>,
): Partial<UnitStore> {
  const armorAllocation = fitArmorToStructure(
    state.armorAllocation,
    next.tonnage,
    next.configuration,
    next.frankenStructure,
  );
  return {
    armorAllocation,
    ...(isPatchworkMechArmor(state)
      ? {
          armorTonnage: resolvePatchworkMechArmorTonnage(
            { ...state, configuration: next.configuration },
            armorAllocation,
          ),
        }
      : {}),
  };
}

// =============================================================================
// Types
// =============================================================================

/** Armor-related actions extracted from UnitStore */
export interface UnitArmorActions {
  setArmorTonnage: (tonnage: number) => void;
  setLocationArmor: (
    location: MechLocation,
    front: number,
    rear?: number,
  ) => void;
  autoAllocateArmor: () => void;
  maximizeArmor: () => void;
  clearAllArmor: () => void;
}

/**
 * Create armor allocation actions for the unit store.
 */
export function createArmorSlice(
  set: UnitSliceSetFn,
  _get: UnitSliceGetFn,
): UnitArmorActions {
  return {
    setArmorTonnage: (tonnage) => {
      if (!Number.isFinite(tonnage)) return;
      set((state) => {
        if (isPatchworkMechArmor(state)) return state;
        return {
          armorTonnage: Math.max(0, tonnage) || 0,
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      });
    },

    setLocationArmor: (location, front, rear) => {
      if (
        !Number.isFinite(front) ||
        (rear !== undefined && !Number.isFinite(rear))
      ) {
        return;
      }
      set((state) => {
        const newAllocation = { ...state.armorAllocation };
        const maxArmor = getMaxArmorForLocation(state.tonnage, location, {
          configuration: state.configuration,
          frankenStructure: state.frankenStructure,
        });

        // Clamp front armor to valid range
        const clampedFront = Math.max(0, Math.min(front, maxArmor));
        newAllocation[location] = clampedFront;

        // Handle rear armor for torso locations
        if (rear !== undefined) {
          // Front + rear cannot exceed location max
          const maxRear = maxArmor - clampedFront;
          const clampedRear = Math.max(0, Math.min(rear, maxRear));

          switch (location) {
            case MechLocation.CENTER_TORSO:
              newAllocation.centerTorsoRear = clampedRear;
              break;
            case MechLocation.LEFT_TORSO:
              newAllocation.leftTorsoRear = clampedRear;
              break;
            case MechLocation.RIGHT_TORSO:
              newAllocation.rightTorsoRear = clampedRear;
              break;
          }
        }

        // BMStructureTab.java:1597-1604 & TestEntity.java:1017-1021:
        // uniform armor preserves deliberate paid armorTonnage; patchwork
        // derives armorTonnage from allocated points via calculateArmorTonnage.
        return {
          armorAllocation: newAllocation,
          ...(isPatchworkMechArmor(state)
            ? {
                armorTonnage: resolvePatchworkMechArmorTonnage(
                  state,
                  newAllocation,
                ),
              }
            : {}),
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      });
    },

    autoAllocateArmor: () =>
      set((state) => {
        if (isPatchworkMechArmor(state)) return state;
        const availablePoints = calculateArmorPoints(
          state.armorTonnage,
          selectArmorMassType(state),
        );
        const allocation = calculateOptimalArmorAllocation(
          availablePoints,
          state.tonnage,
          state.configuration,
        );

        const newAllocation: IArmorAllocation = {
          ...createEmptyArmorAllocation(),
          [MechLocation.HEAD]: allocation.head,
          [MechLocation.CENTER_TORSO]: allocation.centerTorsoFront,
          centerTorsoRear: allocation.centerTorsoRear,
          [MechLocation.LEFT_TORSO]: allocation.leftTorsoFront,
          leftTorsoRear: allocation.leftTorsoRear,
          [MechLocation.RIGHT_TORSO]: allocation.rightTorsoFront,
          rightTorsoRear: allocation.rightTorsoRear,
          [MechLocation.LEFT_ARM]: allocation.leftArm,
          [MechLocation.RIGHT_ARM]: allocation.rightArm,
          [MechLocation.LEFT_LEG]: allocation.leftLeg,
          [MechLocation.RIGHT_LEG]: allocation.rightLeg,
          [MechLocation.CENTER_LEG]: allocation.centerLeg,
          [MechLocation.FRONT_LEFT_LEG]: allocation.frontLeftLeg,
          [MechLocation.FRONT_RIGHT_LEG]: allocation.frontRightLeg,
          [MechLocation.REAR_LEFT_LEG]: allocation.rearLeftLeg,
          [MechLocation.REAR_RIGHT_LEG]: allocation.rearRightLeg,
        };

        return {
          armorAllocation: state.frankenStructure
            ? fitArmorToStructure(
                newAllocation,
                state.tonnage,
                state.configuration,
                state.frankenStructure,
              )
            : newAllocation,
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),

    maximizeArmor: () =>
      set((state) => {
        if (isPatchworkMechArmor(state)) return state;
        const maxTotalArmor = getMaxTotalArmor(
          state.tonnage,
          state.configuration,
          state.frankenStructure,
        );
        const tonnageNeeded = calculateArmorWeight(
          maxTotalArmor,
          selectArmorMassType(state),
        );

        return {
          armorTonnage: tonnageNeeded,
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),

    clearAllArmor: () =>
      set((state) => {
        const armorAllocation = createEmptyArmorAllocation();
        return {
          armorAllocation,
          ...(isPatchworkMechArmor(state)
            ? {
                armorTonnage: resolvePatchworkMechArmorTonnage(
                  state,
                  armorAllocation,
                ),
              }
            : {}),
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),
  };
}
