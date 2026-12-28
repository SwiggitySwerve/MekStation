/**
 * Unit Structure Store - Chassis Actions
 *
 * Actions for chassis configuration:
 * tonnage, configuration, isOmni, mode switching (LAM/QuadVee)
 */

import type {
  LAMMode,
  QuadVeeMode,
} from '@/types/construction/MechConfigurationSystem';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { UnitStore } from '@/unit-editor/unitState';

import { keptSourceCells } from '@/services/construction/editableMechProjection';
import { MechLocation } from '@/types/construction';
import { CockpitType } from '@/types/construction/CockpitType';
import { GyroType } from '@/types/construction/GyroType';
import {
  type InternalStructureType,
  mapDonorStructureType,
} from '@/types/construction/InternalStructureType';
import {
  MechConfiguration,
  getLocationsForConfig,
} from '@/types/construction/MechConfigurationSystem';
import { modifiedPatch } from '@/unit-editor/unitStoreIdentityActions';
import {
  applyDisplacement,
  getEquipmentDisplacedByCockpitChange,
} from '@/utils/construction/displacementUtils';
import {
  createFrankenStructure,
  fitArmorToStructure,
  frankenMekRefusal,
  frankenStructureSlots,
  hasHybridStructure,
  setFrankenDonorTonnage,
  setFrankenDonorType,
} from '@/utils/construction/frankenMek';
import { getAvailableSlotIndices } from '@/utils/construction/slotOperations';
import { fitSpreadItem } from '@/utils/construction/slotOperations/spreadAllocation';
import {
  frankenDonorTypeName,
  syncFrankenStructureToChassis,
} from '@/utils/construction/structureCalculations';
import { INTERNAL_STRUCTURE_EQUIPMENT_ID } from '@/utils/equipment/equipmentConstants';
import { createInternalStructureEquipmentList } from '@/utils/equipment/internalStructureSlotUtils';
import { STRUCTURE_TYPE } from '@/utils/serialization/CustomUnitSerializer';
import { isStillUnofficial } from '@/utils/serialization/unofficialRulesLevel';

import type { UnitSliceSetFn } from './unitSliceTypes';

import { fitArmorPatch } from './useUnitArmorStore';
import {
  applyGyroTypeChange,
  applyInternalStructureTypeChange,
  applyTonnageChange,
  enhancementTechBase,
  fitHeatSinks,
  refitJump,
} from './useUnitStructureStore.helpers';

export interface ChassisActions {
  setTonnage: (tonnage: number) => void;
  setConfiguration: (configuration: MechConfiguration) => void;
  setIsOmni: (isOmni: boolean) => void;
  setLAMMode: (mode: LAMMode) => void;
  setQuadVeeMode: (mode: QuadVeeMode) => void;
  setFrankenMek: (frankenMek: boolean) => void;
  setFrankenDonorTonnage: (location: MechLocation, tonnage: number) => void;
  setFrankenStructureType: (
    location: MechLocation,
    type: InternalStructureType,
  ) => void;
}

/** The equipment with one location's structure slots changed to a new type.
 * Slots of the old type that have no place yet are the location's too. A new
 * slot takes the first free cell there, or waits unplaced
 * (BMStructureTab.java:542-565). */
function swapLocationStructure(
  state: UnitStore,
  location: MechLocation,
  oldType: InternalStructureType,
  newType: InternalStructureType,
): Pick<UnitStore, 'equipment'> {
  const slots = createInternalStructureEquipmentList;
  const oldId = slots(oldType)[0]?.equipmentId;
  const isHere = (item: IMountedEquipmentInstance) =>
    item.location === location &&
    item.equipmentId.startsWith(INTERNAL_STRUCTURE_EQUIPMENT_ID);
  let unplaced =
    frankenStructureSlots(oldType, location) -
    state.equipment.filter(isHere).length;
  const equipment = state.equipment.filter(
    (item) =>
      !isHere(item) &&
      !(item.equipmentId === oldId && !item.location && unplaced-- > 0),
  );
  const free = getAvailableSlotIndices(
    location,
    state.engineType,
    state.engineRating,
    state.gyroType,
    equipment,
    state.armActuators,
    state.cockpitType,
    state.configuration,
    keptSourceCells(state),
  );
  const added = slots(newType)
    .slice(0, frankenStructureSlots(newType, location))
    .map((item, index) =>
      index < free.length ? { ...item, location, slots: [free[index]] } : item,
    );
  return { equipment: [...equipment, ...added] };
}

/** The equipment once a design stops being a FrankenMek: mixed structure types
 * give way to the slots of the one selected type. */
function withOneStructureType(state: UnitStore): UnitStore['equipment'] {
  return state.frankenStructure && hasHybridStructure(state.frankenStructure)
    ? applyInternalStructureTypeChange(
        state.equipment,
        state.internalStructureType,
      )
    : state.equipment;
}

/** Drops the FrankenMek facts: the armor fits the 'Mech's own structure again,
 * and mixed structure types give way to the one selected type's slots. Empty
 * for a design that is not one. */
export function frankenMekOffPatch(state: UnitStore): Partial<UnitStore> {
  const structure = state.frankenStructure;
  if (!structure) return {};
  return {
    frankenStructure: undefined,
    equipment: withOneStructureType(state),
    ...fitArmorPatch(state, { ...state, frankenStructure: undefined }),
  };
}

export function createChassisActions(set: UnitSliceSetFn): ChassisActions {
  return {
    setTonnage: (tonnage) =>
      set((state) => {
        const cockpitType =
          tonnage > 100
            ? CockpitType.SUPER_HEAVY
            : state.cockpitType === CockpitType.SUPER_HEAVY
              ? CockpitType.STANDARD
              : state.cockpitType;
        const gyroType =
          tonnage > 100
            ? GyroType.SUPERHEAVY
            : state.gyroType === GyroType.SUPERHEAVY
              ? GyroType.STANDARD
              : state.gyroType;
        const resized = applyTonnageChange({
          equipment: state.equipment,
          oldTonnage: state.tonnage,
          newTonnage: tonnage,
          engineRating: state.engineRating,
          engineType: state.engineType,
          gyroType: state.gyroType,
          cockpitType: state.cockpitType,
          enhancement: state.enhancement,
          techBase: enhancementTechBase(state),
        });
        const { engineRating } = resized;
        // Past 100 tons the gyro and cockpit change too and take other cells.
        const clearedOfGyro = applyGyroTypeChange(
          resized.equipment,
          state.engineType,
          engineRating,
          state.gyroType,
          gyroType,
        );
        const equipment = applyDisplacement(
          clearedOfGyro,
          getEquipmentDisplacedByCockpitChange(
            { ...state, equipment: clearedOfGyro, engineRating, gyroType },
            cockpitType,
          ),
        );
        const jump = refitJump(state, {
          equipment,
          tonnage,
          engineRating,
          cockpitType: state.cockpitType,
        });

        const frankenStructure =
          state.frankenStructure &&
          syncFrankenStructureToChassis(
            state.frankenStructure,
            state.tonnage,
            tonnage,
            state.configuration,
          );

        return {
          ...jump,
          tonnage,
          cockpitType,
          gyroType,
          engineRating,
          // The new engine may hold more or fewer heat sinks.
          equipment: fitHeatSinks(
            jump.equipment,
            engineRating,
            state.engineType,
            state.heatSinkType,
            state.heatSinkCount,
          ),
          ...(frankenStructure
            ? {
                frankenStructure,
                ...fitArmorPatch(state, {
                  tonnage,
                  configuration: state.configuration,
                  frankenStructure,
                }),
              }
            : {}),
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),

    setConfiguration: (configuration) =>
      set((state) => {
        const locations = new Set(getLocationsForConfig(configuration));
        const armorAllocation = { ...state.armorAllocation };
        for (const location of getLocationsForConfig(state.configuration)) {
          if (!locations.has(location)) armorAllocation[location] = 0;
        }
        return {
          configuration,
          // Java has no in-place configuration change for donor structure (each configuration is
          // its own Mek subclass), so the donor map, keyed by the old locations, is dropped.
          ...(configuration !== state.configuration
            ? { frankenStructure: undefined }
            : {}),
          armorAllocation:
            configuration !== state.configuration && state.frankenStructure
              ? fitArmorToStructure(
                  armorAllocation,
                  state.tonnage,
                  configuration,
                )
              : armorAllocation,
          equipment: (configuration !== state.configuration
            ? withOneStructureType(state)
            : state.equipment
          ).map((item) =>
            fitSpreadItem(
              item.location && !locations.has(item.location as MechLocation)
                ? {
                    ...item,
                    location: undefined,
                    slots: [],
                    spreadSlots: undefined,
                  }
                : item,
              configuration,
            ),
          ),
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),

    setIsOmni: (isOmni) =>
      set((state) =>
        modifiedPatch({
          isOmni,
          // An OmniMek cannot be a FrankenMek (TestMek.java:617-620).
          ...(isOmni ? frankenMekOffPatch(state) : {}),
        }),
      ),

    setFrankenMek: (frankenMek) =>
      set((state) => {
        if (frankenMek === (state.frankenStructure !== undefined)) return state;
        if (!frankenMek) return modifiedPatch(frankenMekOffPatch(state));
        const refusal = frankenMekRefusal({
          isOmni: state.isOmni,
          rulesLevel: state.rulesLevel,
          unofficial: isStillUnofficial(state),
        });
        if (refusal) return state;
        const frankenStructure = createFrankenStructure(
          state.tonnage,
          state.configuration,
          STRUCTURE_TYPE[state.internalStructureType],
        );
        return modifiedPatch({
          frankenStructure,
          ...fitArmorPatch(state, { ...state, frankenStructure }),
        });
      }),

    setFrankenDonorTonnage: (location, value) =>
      set((state) => {
        if (!state.frankenStructure) return state;
        const frankenStructure = setFrankenDonorTonnage(
          state.frankenStructure,
          state.tonnage,
          state.configuration,
          location,
          value,
        );
        if (frankenStructure === state.frankenStructure) return state;
        return modifiedPatch({
          frankenStructure,
          ...fitArmorPatch(state, { ...state, frankenStructure }),
        });
      }),

    setFrankenStructureType: (location, type) =>
      set((state) => {
        if (!state.frankenStructure) return state;
        const oldType = mapDonorStructureType(
          frankenDonorTypeName(state.frankenStructure, location),
        );
        if (type === oldType) return state;
        const frankenStructure = setFrankenDonorType(
          state.frankenStructure,
          state.configuration,
          location,
          STRUCTURE_TYPE[type],
        );
        const next = {
          ...state,
          frankenStructure,
          internalStructureType: hasHybridStructure(frankenStructure)
            ? state.internalStructureType
            : type,
        };
        return modifiedPatch({
          frankenStructure,
          internalStructureType: next.internalStructureType,
          ...swapLocationStructure(next, location, oldType, type),
        });
      }),

    setLAMMode: (lamMode) =>
      set((state) => {
        if (state.configuration !== MechConfiguration.LAM) {
          return state;
        }
        return {
          lamMode,
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),

    setQuadVeeMode: (quadVeeMode) =>
      set((state) => {
        if (state.configuration !== MechConfiguration.QUADVEE) {
          return state;
        }
        return {
          quadVeeMode,
          isModified: true,
          lastModifiedAt: Date.now(),
        };
      }),
  };
}
