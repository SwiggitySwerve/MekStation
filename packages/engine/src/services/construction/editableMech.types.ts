/**
 * Editable mech shape read by CalculationService and ValidationService.
 *
 * `editableMechProjection` builds it from editor state.
 *
 * @spec openspec/specs/construction-services/spec.md
 */
import type { ArmorTypeEnum } from '@/types/construction/ArmorType';
import type { CockpitType } from '@/types/construction/CockpitType';
import type { EngineType } from '@/types/construction/EngineType';
import type { GyroType } from '@/types/construction/GyroType';
import type { HeatSinkType } from '@/types/construction/HeatSinkType';
import type { InternalStructureType } from '@/types/construction/InternalStructureType';
import type { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';
import type { EquipmentCategory } from '@/types/equipment/EquipmentCategory';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import type { ISerializedStructure } from '@/types/unit/UnitSerialization';

import type { IMechBVContext } from './editableMechProjection';

/**
 * Editable mech representation
 *
 * Uses concrete enum types for type safety instead of strings.
 */
export interface IEditableMech {
  readonly bvContext?: IMechBVContext;
  readonly jumpMP?: number;
  readonly configuration?: MechConfiguration;
  readonly id: string;
  readonly chassis: string;
  readonly variant: string;
  readonly tonnage: number;
  readonly techBase: TechBase;
  readonly techBaseMode?: TechBaseMode;
  /** Known chassis identity; an absent source fact must not acquire a default. */
  readonly chassisTechBase?: TechBase;

  // Engine
  readonly engineType: EngineType | string;
  readonly engineRating: number;
  readonly walkMP: number;

  // Structure
  readonly structureType: InternalStructureType | string;
  readonly frankenStructure?: ISerializedStructure;
  readonly gyroType: GyroType | string;
  readonly cockpitType: CockpitType | string;

  // Armor
  readonly armorType: ArmorTypeEnum | string;
  /** Paid tons for uniform armor. Older callers may supply only the allocation. */
  readonly armorTonnage?: number;
  readonly armorAllocation: IArmorAllocation;

  // Heat Sinks
  readonly heatSinkType: HeatSinkType | string;
  readonly heatSinkCount: number;

  // Equipment
  readonly equipment: readonly IEquipmentSlot[];

  // Metadata
  readonly isDirty: boolean;
}

/**
 * Armor allocation per location
 */
export interface IArmorAllocation {
  readonly head: number;
  readonly centerTorso: number;
  readonly centerTorsoRear: number;
  readonly leftTorso: number;
  readonly leftTorsoRear: number;
  readonly rightTorso: number;
  readonly rightTorsoRear: number;
  readonly leftArm: number;
  readonly rightArm: number;
  readonly leftLeg: number;
  readonly rightLeg: number;
  // Quad-specific locations (optional)
  readonly frontLeftLeg?: number;
  readonly frontRightLeg?: number;
  readonly rearLeftLeg?: number;
  readonly rearRightLeg?: number;
  // Tripod-specific location (optional)
  readonly centerLeg?: number;
}

/**
 * Equipment in a critical slot
 */
export interface IEquipmentSlot {
  readonly category?: EquipmentCategory;
  readonly instanceId?: string;
  readonly name?: string;
  readonly slots?: readonly number[];
  readonly splitSlots?: IMountedEquipmentInstance['splitSlots'];
  readonly spreadSlots?: IMountedEquipmentInstance['spreadSlots'];
  readonly criticalSlots?: number;
  readonly isRearMounted?: boolean;
  readonly equipmentId: string;
  readonly location: string;
  readonly slotIndex: number;
}
