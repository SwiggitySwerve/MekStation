/**
 * Tech Base Sync Hook
 *
 * Provides filtered component options based on tech base settings.
 * Handles validation and automatic selection replacement when tech base changes.
 */

import { useMemo, useCallback } from 'react';

import {
  ArmorTypeEnum,
  ARMOR_DEFINITIONS,
  ArmorDefinition,
} from '@/types/construction/ArmorType';
import {
  CockpitType,
  COCKPIT_DEFINITIONS,
  CockpitDefinition,
} from '@/types/construction/CockpitType';
import {
  EngineType,
  ENGINE_DEFINITIONS,
  EngineDefinition,
} from '@/types/construction/EngineType';
import {
  GyroType,
  GYRO_DEFINITIONS,
  GyroDefinition,
} from '@/types/construction/GyroType';
import {
  HeatSinkType,
  HEAT_SINK_DEFINITIONS,
  HeatSinkDefinition,
} from '@/types/construction/HeatSinkType';
import {
  InternalStructureType,
  INTERNAL_STRUCTURE_DEFINITIONS,
  InternalStructureDefinition,
} from '@/types/construction/InternalStructureType';
import { IComponentTechBases } from '@/types/construction/TechBaseConfiguration';
import { IComponentSelections } from '@/unit-editor/multiUnitTabs';
import {
  filterArmorTypes,
  filterCockpitTypes,
  filterEngineTypes,
  filterGyroTypes,
  filterHeatSinkTypes,
  filterStructureTypes,
} from '@/utils/techBaseValidation.filters';

// =============================================================================
// Types
// =============================================================================

export interface FilteredComponentOptions {
  engines: EngineDefinition[];
  gyros: GyroDefinition[];
  structures: InternalStructureDefinition[];
  cockpits: CockpitDefinition[];
  heatSinks: HeatSinkDefinition[];
  armors: ArmorDefinition[];
}

export interface ComponentDefaults {
  engineType: EngineType;
  gyroType: GyroType;
  structureType: InternalStructureType;
  cockpitType: CockpitType;
  heatSinkType: HeatSinkType;
  armorType: ArmorTypeEnum;
}

export interface TechBaseSyncResult {
  /** Filtered component options based on current tech base settings */
  filteredOptions: FilteredComponentOptions;

  /** Default values for each component type (first valid option) */
  defaults: ComponentDefaults;

  /** Check if a specific engine type is valid for current tech base */
  isEngineValid: (engineType: EngineType) => boolean;

  /** Check if a specific gyro type is valid for current tech base */
  isGyroValid: (gyroType: GyroType) => boolean;

  /** Check if a specific structure type is valid for current tech base */
  isStructureValid: (structureType: InternalStructureType) => boolean;

  /** Check if a specific cockpit type is valid for current tech base */
  isCockpitValid: (cockpitType: CockpitType) => boolean;

  /** Check if a specific heat sink type is valid for current tech base */
  isHeatSinkValid: (heatSinkType: HeatSinkType) => boolean;

  /** Check if a specific armor type is valid for current tech base */
  isArmorValid: (armorType: ArmorTypeEnum) => boolean;

  /** Get validated selections (replaces invalid selections with defaults) */
  getValidatedSelections: (
    current: IComponentSelections,
  ) => IComponentSelections;
}

// =============================================================================
// Helper Functions
// =============================================================================

/** The definitions whose type is allowed, in catalog order. */
function definitionsOf<T, D extends { readonly type: T }>(
  definitions: readonly D[],
  allowed: readonly T[],
): D[] {
  return definitions.filter((definition) => allowed.includes(definition.type));
}

/** A check that a type is among the offered options. */
function offeredIn<T>(options: readonly { readonly type: T }[]) {
  return (type: T): boolean => options.some((option) => option.type === type);
}

// =============================================================================
// Hook Implementation
// =============================================================================

/**
 * Hook for tech base synchronization and component filtering
 *
 * @param componentTechBases - Per-component tech base settings
 */
export function useTechBaseSync(
  componentTechBases: IComponentTechBases,
): TechBaseSyncResult {
  // Filter options based on each component's tech base
  const filteredOptions = useMemo<FilteredComponentOptions>(
    () => ({
      engines: definitionsOf(
        ENGINE_DEFINITIONS,
        filterEngineTypes(componentTechBases.engine),
      ),
      gyros: definitionsOf(
        GYRO_DEFINITIONS,
        filterGyroTypes(componentTechBases.gyro),
      ),
      structures: definitionsOf(
        INTERNAL_STRUCTURE_DEFINITIONS,
        filterStructureTypes(componentTechBases.chassis),
      ),
      cockpits: definitionsOf(
        COCKPIT_DEFINITIONS,
        filterCockpitTypes(componentTechBases.chassis),
      ),
      heatSinks: definitionsOf(
        HEAT_SINK_DEFINITIONS,
        filterHeatSinkTypes(componentTechBases.heatsink),
      ),
      armors: definitionsOf(
        ARMOR_DEFINITIONS,
        filterArmorTypes(componentTechBases.armor),
      ),
    }),
    [componentTechBases],
  );

  // Calculate defaults (first valid option for each category)
  const defaults = useMemo<ComponentDefaults>(
    () => ({
      engineType: filteredOptions.engines[0]?.type ?? EngineType.STANDARD,
      gyroType: filteredOptions.gyros[0]?.type ?? GyroType.STANDARD,
      structureType:
        filteredOptions.structures[0]?.type ?? InternalStructureType.STANDARD,
      cockpitType: filteredOptions.cockpits[0]?.type ?? CockpitType.STANDARD,
      heatSinkType: filteredOptions.heatSinks[0]?.type ?? HeatSinkType.SINGLE,
      armorType: filteredOptions.armors[0]?.type ?? ArmorTypeEnum.STANDARD,
    }),
    [filteredOptions],
  );

  // Validation functions
  const validity = useMemo(
    () => ({
      isEngineValid: offeredIn<EngineType>(filteredOptions.engines),
      isGyroValid: offeredIn<GyroType>(filteredOptions.gyros),
      isStructureValid: offeredIn<InternalStructureType>(
        filteredOptions.structures,
      ),
      isCockpitValid: offeredIn<CockpitType>(filteredOptions.cockpits),
      isHeatSinkValid: offeredIn<HeatSinkType>(filteredOptions.heatSinks),
      isArmorValid: offeredIn<ArmorTypeEnum>(filteredOptions.armors),
    }),
    [filteredOptions],
  );

  // Get validated selections
  const getValidatedSelections = useCallback(
    (current: IComponentSelections): IComponentSelections => {
      const {
        isEngineValid,
        isGyroValid,
        isStructureValid,
        isCockpitValid,
        isHeatSinkValid,
        isArmorValid,
      } = validity;
      return {
        ...current,
        engineType: isEngineValid(current.engineType)
          ? current.engineType
          : defaults.engineType,
        gyroType: isGyroValid(current.gyroType)
          ? current.gyroType
          : defaults.gyroType,
        internalStructureType: isStructureValid(current.internalStructureType)
          ? current.internalStructureType
          : defaults.structureType,
        cockpitType: isCockpitValid(current.cockpitType)
          ? current.cockpitType
          : defaults.cockpitType,
        heatSinkType: isHeatSinkValid(current.heatSinkType)
          ? current.heatSinkType
          : defaults.heatSinkType,
        armorType: isArmorValid(current.armorType)
          ? current.armorType
          : defaults.armorType,
      };
    },
    [defaults, validity],
  );

  return {
    filteredOptions,
    defaults,
    ...validity,
    getValidatedSelections,
  };
}
