/**
 * Unit Structure Store Helpers
 *
 * Pure helper functions for engine, gyro, structure, armor, enhancement,
 * and jump jet logic.
 */

import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { CockpitType } from '@/types/construction/CockpitType';
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { HeatSinkType } from '@/types/construction/HeatSinkType';
import type { InternalStructureType } from '@/types/construction/InternalStructureType';
import type { MechConfiguration } from '@/types/construction/MechConfigurationSystem';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';
import type { UnitState } from '@/unit-editor/unitState';
import type { JumpJetType } from '@/utils/construction/movementCalculations';

import { getArmorDefinition } from '@/types/construction/ArmorType';
import { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import { TechBaseComponent } from '@/types/construction/TechBaseConfiguration';
import { TechBase } from '@/types/enums/TechBase';
import { getMaxTotalArmor } from '@/utils/construction/armorCalculations';
import {
  getEquipmentDisplacedByEngineChange,
  getEquipmentDisplacedByGyroChange,
  applyDisplacement,
} from '@/utils/construction/displacementUtils';
import {
  calculateIntegralHeatSinks,
  calculateEngineRating,
  calculateEngineWeight,
  calculateRatedWalkMP,
  calculateWalkMP,
} from '@/utils/construction/engineCalculations';
import {
  getWalkMPRange,
  MAX_ENGINE_RATING,
} from '@/utils/construction/mechWalkRange';
import { getMaxJumpMP } from '@/utils/construction/movementCalculations';
import { sizeRoboticControl } from '@/utils/construction/roboticControl';
import { getEnhancementEquipmentId } from '@/utils/equipment/enhancementEquipmentUtils';
import {
  filterOutJumpJets,
  resizeJumpJetEquipment,
  createInternalStructureEquipmentList,
  filterOutInternalStructure,
  createArmorEquipmentList,
  filterOutArmorSlots,
  resizeHeatSinkEquipment,
  createEnhancementEquipmentList,
  filterOutEnhancementEquipment,
} from '@/utils/equipment/equipmentListUtils';
import { ceilToHalfTon } from '@/utils/physical/weightUtils';

/**
 * The side movement gear is rebuilt for. Mounted MASC keeps its own side, also in
 * a mixed design; otherwise the design's Movement Enhancement choice decides.
 */
export function enhancementTechBase({
  equipment,
  componentTechBases,
}: Pick<UnitState, 'equipment' | 'componentTechBases'>): TechBase {
  for (const side of [TechBase.INNER_SPHERE, TechBase.CLAN]) {
    const id = getEnhancementEquipmentId(MovementEnhancementType.MASC, side);
    if (equipment.some(({ equipmentId }) => equipmentId === id)) return side;
  }
  return componentTechBases[TechBaseComponent.MOVEMENT];
}

// =============================================================================
// Engine Logic
// =============================================================================

interface EngineTypeChangeInput {
  equipment: readonly IMountedEquipmentInstance[];
  oldEngineType: EngineType;
  newEngineType: EngineType;
  gyroType: GyroType;
  engineRating: number;
  heatSinkType: HeatSinkType;
  heatSinkCount: number;
  enhancement: MovementEnhancementType | null;
  tonnage: number;
  techBase: TechBase;
}

interface EngineRatingChangeInput {
  equipment: readonly IMountedEquipmentInstance[];
  oldEngineRating: number;
  engineRating: number;
  engineType: EngineType;
  gyroType: GyroType;
  heatSinkType: HeatSinkType;
  heatSinkCount: number;
  enhancement: MovementEnhancementType | null;
  tonnage: number;
  techBase: TechBase;
}

export function applyEngineTypeChange({
  equipment,
  oldEngineType,
  newEngineType,
  gyroType,
  engineRating,
  heatSinkType,
  heatSinkCount,
  enhancement,
  tonnage,
  techBase,
}: EngineTypeChangeInput): readonly IMountedEquipmentInstance[] {
  // Equipment displacement from engine slot changes
  const displaced = getEquipmentDisplacedByEngineChange(
    equipment,
    oldEngineType,
    engineRating,
    newEngineType,
    engineRating,
    gyroType,
  );
  let updatedEquipment = applyDisplacement(
    equipment,
    displaced.displacedEquipmentIds,
  );

  // Re-sync heat sinks (integral capacity may change)
  updatedEquipment = fitHeatSinks(
    updatedEquipment,
    engineRating,
    newEngineType,
    heatSinkType,
    heatSinkCount,
  );

  // Re-sync enhancement equipment (Supercharger depends on engine weight)
  const engineWeight = calculateEngineWeight(engineRating, newEngineType);
  const nonEnhancementEquipment =
    filterOutEnhancementEquipment(updatedEquipment);
  const enhancementEquipment = createEnhancementEquipmentList(
    enhancement,
    tonnage,
    techBase,
    engineWeight,
  );
  updatedEquipment = [...nonEnhancementEquipment, ...enhancementEquipment];

  return updatedEquipment;
}

/** Take equipment out of the slots a new rating needs (above or below 400). */
function displaceForRating(
  equipment: readonly IMountedEquipmentInstance[],
  engineType: EngineType,
  oldRating: number,
  newRating: number,
  gyroType: GyroType,
): readonly IMountedEquipmentInstance[] {
  return applyDisplacement(
    equipment,
    getEquipmentDisplacedByEngineChange(
      equipment,
      engineType,
      oldRating,
      engineType,
      newRating,
      gyroType,
    ).displacedEquipmentIds,
  );
}

export function applyEngineRatingChange({
  equipment,
  oldEngineRating,
  engineRating,
  engineType,
  gyroType,
  heatSinkType,
  heatSinkCount,
  enhancement,
  tonnage,
  techBase,
}: EngineRatingChangeInput): readonly IMountedEquipmentInstance[] {
  // Re-sync enhancement equipment
  const engineWeight = calculateEngineWeight(engineRating, engineType);
  const nonEnhancementEquipment = filterOutEnhancementEquipment(
    fitHeatSinks(
      displaceForRating(
        equipment,
        engineType,
        oldEngineRating,
        engineRating,
        gyroType,
      ),
      engineRating,
      engineType,
      heatSinkType,
      heatSinkCount,
    ),
  );
  const enhancementEquipment = createEnhancementEquipmentList(
    enhancement,
    tonnage,
    techBase,
    engineWeight,
  );

  return [...nonEnhancementEquipment, ...enhancementEquipment];
}

// =============================================================================
// Gyro Logic
// =============================================================================

export function applyGyroTypeChange(
  equipment: readonly IMountedEquipmentInstance[],
  engineType: EngineType,
  engineRating: number,
  oldGyroType: GyroType,
  newGyroType: GyroType,
): readonly IMountedEquipmentInstance[] {
  const displaced = getEquipmentDisplacedByGyroChange(
    equipment,
    engineType,
    engineRating,
    oldGyroType,
    newGyroType,
  );
  return applyDisplacement(equipment, displaced.displacedEquipmentIds);
}

// =============================================================================
// Internal Structure Logic
// =============================================================================

export function applyInternalStructureTypeChange(
  equipment: readonly IMountedEquipmentInstance[],
  type: InternalStructureType,
): readonly IMountedEquipmentInstance[] {
  const nonStructureEquipment = filterOutInternalStructure(equipment);
  const structureEquipment = createInternalStructureEquipmentList(type);
  return [...nonStructureEquipment, ...structureEquipment];
}

// =============================================================================
// Heat Sink Logic
// =============================================================================

/** Mounts the heat sinks the engine does not hold; see resizeHeatSinkEquipment. */
export function fitHeatSinks(
  equipment: readonly IMountedEquipmentInstance[],
  engineRating: number,
  engineType: EngineType,
  heatSinkType: HeatSinkType,
  heatSinkCount: number,
): IMountedEquipmentInstance[] {
  const integral = calculateIntegralHeatSinks(engineRating, engineType);
  return resizeHeatSinkEquipment(
    equipment,
    heatSinkType,
    Math.max(0, heatSinkCount - integral),
  );
}

// =============================================================================
// Armor Logic
// =============================================================================

export function applyArmorTypeChange(
  equipment: readonly IMountedEquipmentInstance[],
  tonnage: number,
  configuration: MechConfiguration,
  currentArmorTonnage: number,
  newArmorType: ArmorTypeEnum,
  frankenStructure?: ISerializedStructure,
): { equipment: readonly IMountedEquipmentInstance[]; armorTonnage: number } {
  const nonArmorEquipment = filterOutArmorSlots(equipment);
  const armorEquipment = createArmorEquipmentList(newArmorType);

  const maxTotalArmor = getMaxTotalArmor(
    tonnage,
    configuration,
    frankenStructure,
  );
  const newPointsPerTon = getArmorDefinition(newArmorType)?.pointsPerTon ?? 16;
  const maxUsefulTonnage = ceilToHalfTon(maxTotalArmor / newPointsPerTon);
  const cappedTonnage = Math.min(currentArmorTonnage, maxUsefulTonnage);

  return {
    equipment: [...nonArmorEquipment, ...armorEquipment],
    armorTonnage: cappedTonnage,
  };
}

// =============================================================================
// Enhancement Logic
// =============================================================================

export function applyEnhancementChange(
  equipment: readonly IMountedEquipmentInstance[],
  enhancement: MovementEnhancementType | null,
  tonnage: number,
  techBase: TechBase,
  engineRating: number,
  engineType: EngineType,
): readonly IMountedEquipmentInstance[] {
  const nonEnhancementEquipment = filterOutEnhancementEquipment(equipment);
  const engineWeight = calculateEngineWeight(engineRating, engineType);
  const enhancementEquipment = createEnhancementEquipmentList(
    enhancement,
    tonnage,
    techBase,
    engineWeight,
  );

  return [...nonEnhancementEquipment, ...enhancementEquipment];
}

// =============================================================================
// Jump Jet Logic
// =============================================================================

export function applyJumpMPChange(
  equipment: readonly IMountedEquipmentInstance[],
  tonnage: number,
  engineRating: number,
  jumpJetType: JumpJetType,
  newJumpMP: number,
  cockpitType: CockpitType,
): { equipment: readonly IMountedEquipmentInstance[]; jumpMP: number } {
  const walkMP = calculateRatedWalkMP(engineRating, tonnage, cockpitType);
  const maxJump = getMaxJumpMP(walkMP, jumpJetType);
  const clampedJumpMP = Math.max(0, Math.min(newJumpMP, maxJump));

  return {
    equipment: resizeJumpJetEquipment(
      equipment,
      tonnage,
      clampedJumpMP,
      jumpJetType,
    ),
    jumpMP: clampedJumpMP,
  };
}

/**
 * The jump MP and jets after a change that can lower the walk: a jump the new
 * walk does not allow drops to its limit (MegaMek TestMek.java:140-154,717-725).
 */
export function lowerJumpToWalk(
  equipment: readonly IMountedEquipmentInstance[],
  tonnage: number,
  engineRating: number,
  jumpJetType: JumpJetType,
  jumpMP: number,
  cockpitType: CockpitType,
): { equipment: readonly IMountedEquipmentInstance[]; jumpMP: number } {
  const lowered = applyJumpMPChange(
    equipment,
    tonnage,
    engineRating,
    jumpJetType,
    jumpMP,
    cockpitType,
  );
  return lowered.jumpMP < jumpMP ? lowered : { equipment, jumpMP };
}

export function applyJumpJetTypeChange(
  equipment: readonly IMountedEquipmentInstance[],
  tonnage: number,
  engineRating: number,
  currentJumpMP: number,
  newJumpJetType: JumpJetType,
  cockpitType: CockpitType,
): { equipment: readonly IMountedEquipmentInstance[]; jumpMP: number } {
  const walkMP = calculateRatedWalkMP(engineRating, tonnage, cockpitType);
  const maxJump = getMaxJumpMP(walkMP, newJumpJetType);
  const clampedJumpMP = Math.min(currentJumpMP, maxJump);

  return {
    equipment: resizeJumpJetEquipment(
      equipment,
      tonnage,
      clampedJumpMP,
      newJumpJetType,
    ),
    jumpMP: clampedJumpMP,
  };
}

// =============================================================================
// Tonnage Logic
// =============================================================================

interface TonnageChangeInput {
  equipment: readonly IMountedEquipmentInstance[];
  oldTonnage: number;
  newTonnage: number;
  engineRating: number;
  engineType: EngineType;
  gyroType: GyroType;
  cockpitType: CockpitType;
  enhancement: MovementEnhancementType | null;
  techBase: TechBase;
  jumpMP: number;
  jumpJetType: JumpJetType;
}

export function applyTonnageChange({
  equipment,
  oldTonnage,
  newTonnage,
  engineRating,
  engineType,
  gyroType,
  cockpitType,
  enhancement,
  techBase,
  jumpMP,
  jumpJetType,
}: TonnageChangeInput): {
  equipment: readonly IMountedEquipmentInstance[];
  engineRating: number;
  jumpMP: number;
} {
  // Keep the walk: read it with the cockpit rule (Mek.java:1720-1734), then size the
  // engine for the new tonnage the way MegaMekLab does (BMStructureTab.java:618-622).
  // A walk whose engine would pass the maximum drops to the highest that fits.
  const range = getWalkMPRange(newTonnage, cockpitType);
  const keptWalk = Math.max(
    range.min,
    calculateWalkMP(engineRating, oldTonnage, cockpitType),
  );
  const keptRating = calculateEngineRating(newTonnage, keptWalk, cockpitType);
  const newEngineRating =
    keptRating <= MAX_ENGINE_RATING
      ? keptRating
      : calculateEngineRating(newTonnage, range.max, cockpitType);

  // Re-sync enhancement equipment since MASC depends on tonnage
  const engineWeight = calculateEngineWeight(newEngineRating, engineType);

  let updatedEquipment = filterOutEnhancementEquipment(
    displaceForRating(
      equipment,
      engineType,
      engineRating,
      newEngineRating,
      gyroType,
    ),
  );
  updatedEquipment = filterOutJumpJets(updatedEquipment);

  const enhancementEquipment = createEnhancementEquipmentList(
    enhancement,
    newTonnage,
    techBase,
    engineWeight,
  );

  // Recreate jump jet equipment (weight varies by tonnage class), with the jump
  // held to what the new walk allows.
  const jump = applyJumpMPChange(
    [
      ...updatedEquipment.map((item) => sizeRoboticControl(item, newTonnage)),
      ...enhancementEquipment,
    ],
    newTonnage,
    newEngineRating,
    jumpJetType,
    jumpMP,
    cockpitType,
  );

  return {
    equipment: jump.equipment,
    engineRating: newEngineRating,
    jumpMP: jump.jumpMP,
  };
}
