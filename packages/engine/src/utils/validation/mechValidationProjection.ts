import type { IValidatableUnit } from '@/types/validation/UnitValidationInterfaces';
import type { IComponentSelections } from '@/unit-editor/multiUnitTabs';
/** React-free owner of editor construction selections and validation inputs. */
import type { UnitState } from '@/unit-editor/unitState';
import type { MechBuildConfig } from '@/utils/construction/constructionRules/types';

import { getTotalAllocatedArmor } from '@/types/construction/ArmorAllocation';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { RulesLevel, Era, getEraForYear, TechBase } from '@/types/enums';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getMaxTotalArmor } from '@/utils/construction/armorCalculations';
import { resolveEditorInstallationBreakdown } from '@/utils/construction/editorMechWeight';
import { getEquipmentSlotIssues } from '@/utils/construction/slotOperations/placement';
import { isExplicitValidationYear } from '@/utils/construction/validationYear';
import { getEquipmentPayloadWeight } from '@/utils/equipment/equipmentWeightAccounting';

import type {
  UnitMetadata,
  ArmorValidationData,
  StructureValidationData,
  EquipmentValidationData,
  WeightValidationData,
  MechValidatableUnit,
} from './mechValidationProjection.types';

import { buildArmorByLocation } from './armorValidationUtils';
import { projectMechFrame } from './mechFrameProjection';
import { buildSlotsByLocation } from './slotValidationUtils';
import { assessUnitWeight } from './unitWeight';

export type MechConstructionSelections = IComponentSelections &
  Partial<Pick<UnitState, 'bvContext' | 'equipment'>> &
  Pick<
    UnitState,
    | 'configuration'
    | 'lamType'
    | 'techBaseMode'
    | 'techBase'
    | 'tonnage'
    | 'armorTonnage'
  >;

/** Shared facts for weight, validity and the campaign construction adapter. */
export function getMechConstructionSelections(
  state: MechConstructionSelections,
): MechConstructionSelections {
  return {
    bvContext: state.bvContext,
    equipment: state.equipment,
    tonnage: state.tonnage,
    techBase: state.techBase,
    configuration: state.configuration,
    frankenStructure: state.frankenStructure,
    lamType: state.lamType,
    techBaseMode: state.techBaseMode,
    engineType: state.engineType,
    engineRating: state.engineRating,
    gyroType: state.gyroType,
    internalStructureType: state.internalStructureType,
    cockpitType: state.cockpitType,
    heatSinkType: state.heatSinkType,
    heatSinkCount: state.heatSinkCount,
    armorType: state.armorType,
    armorTonnage: state.armorTonnage,
    jumpMP: state.jumpMP,
    jumpJetType: state.jumpJetType,
  };
}

/** Construction adapter: selections come from the same owner as editor validation. */
export function projectMechBuildConfig(
  state: MechConstructionSelections & Pick<UnitState, 'armorAllocation'>,
): MechBuildConfig {
  const selections = getMechConstructionSelections(state);
  const { components } = resolveEditorInstallationBreakdown(
    selections.tonnage,
    selections,
    selections.configuration,
  );
  return {
    ...components,
    armorType: selections.armorType,
    totalArmorPoints: getTotalAllocatedArmor(
      state.armorAllocation,
      selections.configuration,
    ),
  };
}

function projectMechMetadata(
  state: Pick<
    UnitState,
    'id' | 'name' | 'unitType' | 'techBase' | 'rulesLevel' | 'year'
  > & {
    originalBuildYear?: number;
    extinctionYear?: number;
    cost?: number;
    battleValue?: number;
  },
): UnitMetadata {
  return {
    id: state.id || 'new-unit',
    name: state.name || 'Unnamed',
    unitType: state.unitType || UnitType.BATTLEMECH,
    techBase: state.techBase || TechBase.INNER_SPHERE,
    rulesLevel: state.rulesLevel || RulesLevel.STANDARD,
    year: state.year || 3025,
    ...(isExplicitValidationYear(state.originalBuildYear)
      ? { originalBuildYear: state.originalBuildYear }
      : {}),
    era: state.year ? getEraForYear(state.year) : Era.DARK_AGE,
    extinctionYear: state.extinctionYear,
    cost: state.cost ?? 0,
    battleValue: state.battleValue ?? 0,
  };
}

/** Preserve the editor's empty-tonnage default at one boundary. */
export function getMechValidationTonnage(tonnage: number): number {
  return tonnage || 20;
}

export function projectMechArmor(
  state: Pick<UnitState, 'tonnage' | 'configuration' | 'armorAllocation'> &
    Partial<
      Pick<
        UnitState,
        'armorTonnage' | 'armorType' | 'frankenStructure' | 'bvContext'
      >
    >,
): ArmorValidationData {
  const tonnage = getMechValidationTonnage(state.tonnage);
  const sourceArmor =
    state.armorType !== undefined &&
    state.armorType === state.bvContext?.types.armorType
      ? state.bvContext?.source.armor
      : undefined;
  const sourceArmorType = sourceArmor?.type;
  const hasPatchworkArmor =
    state.armorType === ArmorTypeEnum.PATCHWORK ||
    sourceArmorType?.trim().toUpperCase() === 'PATCHWORK';
  return {
    totalArmorPoints: getTotalAllocatedArmor(
      state.armorAllocation,
      state.configuration,
    ),
    maxArmorPoints: getMaxTotalArmor(
      tonnage,
      state.configuration,
      state.frankenStructure,
    ),
    armorByLocation: buildArmorByLocation(
      state.armorAllocation,
      tonnage,
      state.configuration,
      state.frankenStructure,
    ),
    ...(state.configuration !== undefined
      ? { configuration: state.configuration }
      : {}),
    ...(state.armorTonnage !== undefined
      ? { armorTonnage: state.armorTonnage }
      : {}),
    ...(sourceArmorType !== undefined ? { sourceArmorType } : {}),
    ...(hasPatchworkArmor
      ? { hasPatchworkArmor: true, patchworkArmor: sourceArmor }
      : {}),
    ...(state.frankenStructure !== undefined
      ? { frankenStructure: state.frankenStructure }
      : {}),
  };
}

function projectMechStructure(
  selections: MechConstructionSelections,
): StructureValidationData {
  return {
    engineType: selections.engineType,
    engineRating: selections.engineRating,
    gyroType: selections.gyroType,
    cockpitType: selections.cockpitType,
    internalStructureType: selections.internalStructureType,
    armorType: selections.armorType,
    techBaseMode: selections.techBaseMode,
    heatSinkCount: selections.heatSinkCount,
    heatSinkType: selections.heatSinkType,
  };
}

export interface MechEquipmentDependencies {
  equipmentRegistryReady: boolean;
  equipmentCatalog: NonNullable<IValidatableUnit['equipmentCatalog']>;
}

function projectMechEquipment(
  state: Pick<
    UnitState,
    | 'equipment'
    | 'configuration'
    | 'engineType'
    | 'engineRating'
    | 'gyroType'
    | 'cockpitType'
    | 'armActuators'
    | 'tonnage'
  >,
  dependencies: MechEquipmentDependencies,
): EquipmentValidationData {
  return {
    mountedEquipment: state.equipment,
    equipmentCatalog: dependencies.equipmentRegistryReady
      ? dependencies.equipmentCatalog
      : [],
    slotsByLocation: buildSlotsByLocation(state.equipment, state.configuration),
    equipmentSlotIssues: getEquipmentSlotIssues(
      state.equipment,
      state.configuration,
      state.engineType,
      state.engineRating,
      state.gyroType,
      state.armActuators,
      state.cockpitType,
      state.tonnage,
    ),
  };
}

export function projectMechWeight(
  state: Pick<UnitState, 'tonnage' | 'equipment'>,
  totalStructuralWeight: number,
): WeightValidationData {
  const maxWeight = Number.isNaN(state.tonnage)
    ? Number.NaN
    : getMechValidationTonnage(state.tonnage);
  const equipmentWeight = getEquipmentPayloadWeight(state.equipment);
  const allocatedWeight = totalStructuralWeight + equipmentWeight;
  const assessment = assessUnitWeight(allocatedWeight, maxWeight, {
    unitType: UnitType.BATTLEMECH,
  });
  return {
    allocatedWeight,
    maxWeight,
    structuralWeight: totalStructuralWeight,
    equipmentWeight,
    remainingWeight: assessment.remaining,
    isValid: !assessment.overweight,
  };
}

/** Weight remains supplied by useUnitCalculations; its complete sum has no pure owner. */
export interface MechValidationDependencies extends MechEquipmentDependencies {
  totalStructuralWeight: number;
}

export function projectMechValidation(
  state: UnitState,
  dependencies: MechValidationDependencies,
): MechValidatableUnit {
  const selections = getMechConstructionSelections(state);
  const metadata = projectMechMetadata(state);
  const weight = projectMechWeight(
    { tonnage: selections.tonnage, equipment: state.equipment },
    dependencies.totalStructuralWeight,
  );
  return {
    id: metadata.id,
    name: metadata.name,
    unitType: metadata.unitType,
    techBase: metadata.techBase,
    rulesLevel: metadata.rulesLevel,
    era: metadata.era,
    introductionYear: metadata.year,
    ...(metadata.originalBuildYear !== undefined
      ? { originalBuildYear: metadata.originalBuildYear }
      : {}),
    ...(state.isOmni ? { isOmni: true } : {}),
    extinctionYear: metadata.extinctionYear,
    weight: weight.maxWeight,
    cost: metadata.cost,
    battleValue: metadata.battleValue,
    ...projectMechStructure(selections),
    ...projectMechArmor({
      ...selections,
      armorAllocation: state.armorAllocation,
    }),
    allocatedWeight: weight.allocatedWeight,
    maxWeight: weight.maxWeight,
    ...projectMechEquipment(
      {
        ...selections,
        equipment: state.equipment,
        armActuators: state.armActuators,
      },
      dependencies,
    ),
    mechFrame: projectMechFrame(state),
    ...(state.failedEquipment && state.failedEquipment.length > 0
      ? { failedEquipment: state.failedEquipment }
      : {}),
  };
}
