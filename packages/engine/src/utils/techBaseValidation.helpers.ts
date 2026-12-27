import type { TechBaseComponent } from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';
import type { ISelectionMemory } from '@/unit-editor/unitState';

import { resolveXXLEngineSide } from '@/types/construction/EngineType';

import { COMPONENT_AFFECTED_SELECTIONS } from './techBaseValidation.mapping';
import {
  COMPONENT_VALIDATORS,
  type ComponentSelections,
  type ComponentValidator,
} from './techBaseValidation.types';

export function getValueWithMemory<T>(
  validator: ComponentValidator<T>,
  currentValue: T,
  techBase: TechBase,
  memoryValue?: T,
): T {
  if (memoryValue !== undefined && validator.isValid(memoryValue, techBase)) {
    return memoryValue;
  }

  if (validator.isValid(currentValue, techBase)) {
    return currentValue;
  }

  return validator.getDefault(techBase);
}

export function getSelectionWithMemory(
  component: TechBaseComponent,
  newTechBase: TechBase,
  currentSelections: ComponentSelections,
  memory: ISelectionMemory,
): Partial<ComponentSelections> {
  const updates: Partial<ComponentSelections> = {};
  const affectedSelections = COMPONENT_AFFECTED_SELECTIONS[component];

  /** Record the selection for one key, only when it moves. */
  const apply = <K extends keyof ComponentSelections>(
    key: K,
    validator: ComponentValidator<ComponentSelections[K]>,
    memoryValue: ComponentSelections[K] | undefined,
    currentValue: ComponentSelections[K],
  ): void => {
    const newValue = getValueWithMemory(
      validator,
      currentValue,
      newTechBase,
      memoryValue,
    );
    if (newValue !== currentSelections[key]) {
      updates[key] = newValue;
    }
  };

  for (const selectionKey of affectedSelections) {
    switch (selectionKey) {
      case 'engineType': {
        const memoryValue =
          memory.engine[newTechBase] &&
          resolveXXLEngineSide(memory.engine[newTechBase], newTechBase);
        apply(
          'engineType',
          COMPONENT_VALIDATORS.engine,
          memoryValue,
          // Both sides build an XXL, so the choice survives a side change.
          resolveXXLEngineSide(currentSelections.engineType, newTechBase),
        );
        break;
      }
      case 'gyroType':
        apply(
          'gyroType',
          COMPONENT_VALIDATORS.gyro,
          memory.gyro[newTechBase],
          currentSelections.gyroType,
        );
        break;
      case 'internalStructureType':
        apply(
          'internalStructureType',
          COMPONENT_VALIDATORS.structure,
          memory.structure[newTechBase],
          currentSelections.internalStructureType,
        );
        break;
      case 'cockpitType':
        apply(
          'cockpitType',
          COMPONENT_VALIDATORS.cockpit,
          memory.cockpit[newTechBase],
          currentSelections.cockpitType,
        );
        break;
      case 'heatSinkType':
        apply(
          'heatSinkType',
          COMPONENT_VALIDATORS.heatSink,
          memory.heatSink[newTechBase],
          currentSelections.heatSinkType,
        );
        break;
      case 'armorType':
        apply(
          'armorType',
          COMPONENT_VALIDATORS.armor,
          memory.armor[newTechBase],
          currentSelections.armorType,
        );
        break;
    }
  }

  return updates;
}
