/**
 * Tech Base Validation Utilities - Public Aggregator
 *
 * High-level entry point used by stores and UI code. Re-exports the
 * shared types and the helper functions, and provides the orchestrating
 * `getFullyValidatedSelections` function.
 *
 * The shared interfaces and the COMPONENT_VALIDATORS registry live in
 * `techBaseValidation.types.ts`. The selection-update helpers live in
 * `techBaseValidation.helpers.ts`. The component-to-affected-selection
 * mapping lives in `techBaseValidation.mapping.ts`. None of those may
 * import from this file or a 3-way cycle returns.
 */

import type { TechBase } from '@/types/enums/TechBase';
import type { ISelectionMemory } from '@/unit-editor/unitState';

import { resolveXXLEngineSide } from '@/types/construction/EngineType';
import {
  type IComponentTechBases,
  TechBaseMode,
} from '@/types/construction/TechBaseConfiguration';

import { isComponentAllowedForTechMode } from './techBaseValidation.compatibility';
import { getValueWithMemory } from './techBaseValidation.helpers';
import {
  COMPONENT_VALIDATORS,
  type ComponentSelections,
  type ComponentValidator,
} from './techBaseValidation.types';

// Re-export shared types/registry so existing consumers keep working.
export { type ComponentSelections } from './techBaseValidation.types';

export {
  getValidatedSelectionUpdates,
  getSelectionWithMemory,
} from './techBaseValidation.helpers';

/** Mixed components retain their own legal family independently of chassis. */
function getMixedSelection<T>(
  validator: ComponentValidator<T>,
  current: T,
  fallbackTechBase: TechBase,
): T {
  return isComponentAllowedForTechMode(
    TechBaseMode.MIXED,
    fallbackTechBase,
    (side) => validator.isValid(current, side),
  )
    ? current
    : validator.getDefault(fallbackTechBase);
}

export function getFullyValidatedSelections(
  componentTechBases: IComponentTechBases,
  currentSelections: ComponentSelections,
  memory?: ISelectionMemory,
  memoryTechBase?: TechBase,
  mode?: TechBaseMode,
): ComponentSelections {
  const { engine, gyro, structure, cockpit, heatSink, armor } =
    COMPONENT_VALIDATORS;
  // Both sides build an XXL, so the choice survives a side change.
  const engineType = resolveXXLEngineSide(
    currentSelections.engineType,
    componentTechBases.engine,
  );

  if (mode === TechBaseMode.MIXED) {
    // MegaMek 48fcb2f64 TestEntity.java:1266-1269,1320-1323,1346-1349,
    // 1373-1376,1432-1435 gates opposite-tech rejection on !isMixedTech().
    // MtfFile.java:374-382 reads a Mixed structure by its named component type.
    return {
      engineType: getMixedSelection(
        engine,
        engineType,
        componentTechBases.engine,
      ),
      gyroType: getMixedSelection(
        gyro,
        currentSelections.gyroType,
        componentTechBases.gyro,
      ),
      internalStructureType: getMixedSelection(
        structure,
        currentSelections.internalStructureType,
        componentTechBases.chassis,
      ),
      cockpitType: getMixedSelection(
        cockpit,
        currentSelections.cockpitType,
        componentTechBases.chassis,
      ),
      heatSinkType: getMixedSelection(
        heatSink,
        currentSelections.heatSinkType,
        componentTechBases.heatsink,
      ),
      armorType: getMixedSelection(
        armor,
        currentSelections.armorType,
        componentTechBases.armor,
      ),
    };
  }

  // Memory applies only with both the memory and the side it is read for.
  return {
    engineType: getValueWithMemory(
      engine,
      engineType,
      componentTechBases.engine,
      memoryTechBase ? memory?.engine[memoryTechBase] : undefined,
    ),
    gyroType: getValueWithMemory(
      gyro,
      currentSelections.gyroType,
      componentTechBases.gyro,
      memoryTechBase ? memory?.gyro[memoryTechBase] : undefined,
    ),
    internalStructureType: getValueWithMemory(
      structure,
      currentSelections.internalStructureType,
      componentTechBases.chassis,
      memoryTechBase ? memory?.structure[memoryTechBase] : undefined,
    ),
    cockpitType: getValueWithMemory(
      cockpit,
      currentSelections.cockpitType,
      componentTechBases.chassis,
      memoryTechBase ? memory?.cockpit[memoryTechBase] : undefined,
    ),
    heatSinkType: getValueWithMemory(
      heatSink,
      currentSelections.heatSinkType,
      componentTechBases.heatsink,
      memoryTechBase ? memory?.heatSink[memoryTechBase] : undefined,
    ),
    armorType: getValueWithMemory(
      armor,
      currentSelections.armorType,
      componentTechBases.armor,
      memoryTechBase ? memory?.armor[memoryTechBase] : undefined,
    ),
  };
}
