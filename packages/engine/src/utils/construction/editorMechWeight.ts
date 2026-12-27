import type { IComponentSelections } from '@/unit-editor/multiUnitTabs';
import type { UnitState } from '@/unit-editor/unitState';

import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { StructuralComponents } from './constructionRules/types';
import type { RetainedSystemWeightBreakdown } from './retainedSystemWeight';

import { getMechWeightBreakdown } from './constructionRules/tonnage';
import { calculateEngineWeight } from './engineCalculations';
import { JumpJetType } from './movementCalculations';
import {
  getRetainedEquipmentWeightBreakdown,
  installedJumpJetLocations,
} from './retainedEquipmentWeight';

export type EditorWeightSelections = Omit<IComponentSelections, 'armorType'> &
  Partial<Pick<UnitState, 'lamType' | 'bvContext' | 'equipment' | 'techBase'>>;

const ZERO_RETAINED_TERMS: RetainedSystemWeightBreakdown = {
  miscEquipment: 0,
  ammo: 0,
  powerAmplifiers: 0,
  armoredComponents: 0,
};

/** Resolve the live editor selections and expose the priced retained sub-terms
 * from the real BattleMech owner without re-pricing. */
export function resolveEditorInstallationBreakdown(
  tonnage: number,
  selections: EditorWeightSelections,
  configuration: MechConfiguration = MechConfiguration.BIPED,
): {
  engineWeight: number;
  retainedEquipmentWeight: number;
  retainedTerms: RetainedSystemWeightBreakdown;
  components: StructuralComponents;
} {
  const engineWeight = calculateEngineWeight(
    selections.engineRating,
    selections.engineType,
  );
  const jumpMP = selections.jumpMP ?? 0;
  const jumpJetType = selections.jumpJetType ?? JumpJetType.STANDARD;
  const context = selections.bvContext;
  const { jets, retainedEquipmentWeight, terms } =
    selections.techBase && selections.equipment
      ? getRetainedEquipmentWeightBreakdown(
          {
            tonnage,
            engineWeight,
            configuration,
            frankenStructure: selections.frankenStructure,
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
          terms: ZERO_RETAINED_TERMS,
          jets: { count: jumpMP, type: jumpJetType },
        };
  return {
    engineWeight,
    retainedEquipmentWeight,
    retainedTerms: terms,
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
      ...(selections.frankenStructure && jets.count
        ? {
            jumpJetLocations: installedJumpJetLocations(
              selections.equipment ?? [],
              context?.sourceOnlySlots,
            ),
          }
        : {}),
      ...(jets.count && jets.type !== JumpJetType.STANDARD
        ? { jumpJetType: jets.type }
        : {}),
      ...(configuration === MechConfiguration.LAM && selections.lamType
        ? { lamType: selections.lamType }
        : {}),
    },
  };
}

export function getEditorMechWeightBreakdown(
  tonnage: number,
  selections: EditorWeightSelections,
  armorTonnage: number,
  configuration: MechConfiguration = MechConfiguration.BIPED,
): ReturnType<typeof getMechWeightBreakdown> & {
  readonly retainedTerms: RetainedSystemWeightBreakdown;
} {
  const { engineWeight, retainedEquipmentWeight, retainedTerms, components } =
    resolveEditorInstallationBreakdown(tonnage, selections, configuration);
  return {
    ...getMechWeightBreakdown(
      components,
      armorTonnage,
      retainedEquipmentWeight,
      engineWeight,
    ),
    retainedTerms,
  };
}

export function getEditorMechWeight(
  tonnage: number,
  selections: EditorWeightSelections,
  armorTonnage: number,
  configuration: MechConfiguration = MechConfiguration.BIPED,
): ReturnType<typeof getMechWeightBreakdown> {
  const { weights, heatSinkSummary, jumpJetSlots } =
    getEditorMechWeightBreakdown(
      tonnage,
      selections,
      armorTonnage,
      configuration,
    );
  return { weights, heatSinkSummary, jumpJetSlots };
}
