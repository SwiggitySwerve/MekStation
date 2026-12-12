import type { UnitState } from '@/stores/unitState';
import type { IComponentSelections } from '@/stores/useMultiUnitStore.types';

import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { StructuralComponents } from './constructionRules/types';

import { getMechWeightBreakdown } from './constructionRules/tonnage';
import { calculateEngineWeight } from './engineCalculations';
import { JumpJetType } from './movementCalculations';
import { getRetainedEquipmentWeight } from './retainedEquipmentWeight';

export type EditorWeightSelections = Omit<IComponentSelections, 'armorType'> &
  Partial<Pick<UnitState, 'lamType' | 'bvContext' | 'equipment' | 'techBase'>>;

/** Resolve the live editor selections before describing installed equipment
 * to construction. The original movement summary remains available for play. */
export function resolveEditorInstallation(
  tonnage: number,
  selections: EditorWeightSelections,
  configuration: MechConfiguration = MechConfiguration.BIPED,
): {
  engineWeight: number;
  retainedEquipmentWeight: number;
  components: StructuralComponents;
} {
  const engineWeight = calculateEngineWeight(
    selections.engineRating,
    selections.engineType,
  );
  const jumpMP = selections.jumpMP ?? 0;
  const jumpJetType = selections.jumpJetType ?? JumpJetType.STANDARD;
  const context = selections.bvContext;
  const { jets, retainedEquipmentWeight } =
    selections.techBase && selections.equipment
      ? getRetainedEquipmentWeight(
          {
            tonnage,
            engineWeight,
            configuration,
            engineType: selections.engineType,
            techBase: selections.techBase,
            equipment: selections.equipment,
            originalEquipment: context?.equipment,
            sourceOnlySlots: context?.sourceOnlySlots ?? [],
            criticalSlots: context?.source.criticalSlots,
            sourceMovement: context?.source.movement,
          },
          jumpMP,
          jumpJetType,
        )
      : {
          retainedEquipmentWeight: 0,
          jets: { count: jumpMP, type: jumpJetType },
        };
  return {
    engineWeight,
    retainedEquipmentWeight,
    components: {
      tonnage,
      configuration,
      frankenStructure: selections.frankenStructure,
      engineType: selections.engineType,
      engineRating: selections.engineRating,
      gyroType: selections.gyroType,
      cockpitType: selections.cockpitType,
      internalStructureType: selections.internalStructureType,
      heatSinkType: selections.heatSinkType,
      totalHeatSinks: selections.heatSinkCount,
      jumpMP: jets.count,
      ...(jets.count && jets.type !== JumpJetType.STANDARD
        ? { jumpJetType: jets.type }
        : {}),
      ...(configuration === MechConfiguration.LAM && selections.lamType
        ? { lamType: selections.lamType }
        : {}),
    },
  };
}

export function getEditorMechWeight(
  tonnage: number,
  selections: EditorWeightSelections,
  armorTonnage: number,
  configuration: MechConfiguration = MechConfiguration.BIPED,
): ReturnType<typeof getMechWeightBreakdown> {
  const { engineWeight, retainedEquipmentWeight, components } =
    resolveEditorInstallation(tonnage, selections, configuration);
  return getMechWeightBreakdown(
    components,
    armorTonnage,
    retainedEquipmentWeight,
    engineWeight,
  );
}
