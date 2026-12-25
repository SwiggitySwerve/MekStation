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
import type { UnitStore } from '@/unit-editor/unitState';

import { MechLocation } from '@/types/construction';
import { CockpitType } from '@/types/construction/CockpitType';
import { GyroType } from '@/types/construction/GyroType';
import {
  MechConfiguration,
  getLocationsForConfig,
} from '@/types/construction/MechConfigurationSystem';
import { modifiedPatch } from '@/unit-editor/unitStoreIdentityActions';
import {
  createFrankenStructure,
  fitArmorToStructure,
  frankenMekRefusal,
  hasHybridStructure,
  setFrankenDonorTonnage,
} from '@/utils/construction/frankenMek';
import { fitSpreadItem } from '@/utils/construction/slotOperations/spreadAllocation';
import { syncFrankenStructureToChassis } from '@/utils/construction/structureCalculations';
import { STRUCTURE_TYPE } from '@/utils/serialization/CustomUnitSerializer';
import { isStillUnofficial } from '@/utils/serialization/unofficialRulesLevel';

import type { UnitSliceSetFn } from './unitSliceTypes';

import { fitArmorPatch } from './useUnitArmorStore';
import {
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
}

/** Drops the FrankenMek facts: the armor fits the 'Mech's own structure again,
 * and mixed structure types give way to the one selected type's slots. Empty
 * for a design that is not one. */
export function frankenMekOffPatch(state: UnitStore): Partial<UnitStore> {
  const structure = state.frankenStructure;
  if (!structure) return {};
  return {
    frankenStructure: undefined,
    ...(hasHybridStructure(structure)
      ? {
          equipment: applyInternalStructureTypeChange(
            state.equipment,
            state.internalStructureType,
          ),
        }
      : {}),
    ...fitArmorPatch(state, { ...state, frankenStructure: undefined }),
  };
}

export function createChassisActions(set: UnitSliceSetFn): ChassisActions {
  return {
    setTonnage: (tonnage) =>
      set((state) => {
        const { equipment, engineRating } = applyTonnageChange({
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
          tonnage,
          cockpitType:
            tonnage > 100
              ? CockpitType.SUPER_HEAVY
              : state.cockpitType === CockpitType.SUPER_HEAVY
                ? CockpitType.STANDARD
                : state.cockpitType,
          gyroType:
            tonnage > 100
              ? GyroType.SUPERHEAVY
              : state.gyroType === GyroType.SUPERHEAVY
                ? GyroType.STANDARD
                : state.gyroType,
          engineRating,
          jumpMP: jump.jumpMP,
          jumpJetType: jump.jumpJetType,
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
          equipment: state.equipment.map((item) =>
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
