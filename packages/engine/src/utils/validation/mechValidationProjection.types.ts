/** Public contracts for the pure mech validation projection and its hook adapters. */
import type { TechBaseMode } from '@/types/construction/TechBaseConfiguration';
import type { RulesLevel, Era, TechBase } from '@/types/enums';
import type {
  MechConfiguration,
  UnitType,
} from '@/types/unit/BattleMechInterfaces';
import type {
  ISerializedArmor,
  ISerializedStructure,
} from '@/types/unit/UnitSerialization';
import type {
  IArmorByLocation,
  ICriticalSlotIssue,
  ISlotsByLocation,
  IValidatableUnit,
} from '@/types/validation/UnitValidationInterfaces';

export interface UnitMetadata {
  /** Unit ID */
  id: string;
  /** Unit name */
  name: string;
  /** Unit type */
  unitType: UnitType;
  /** Tech base */
  techBase: TechBase;
  /** Rules level */
  rulesLevel: RulesLevel;
  /** Introduction year */
  year: number;
  /** Positive original build year preserved from native source, when present */
  originalBuildYear?: number;
  /** Era (derived from year) */
  era: Era;
  /** Extinction year (optional) */
  extinctionYear?: number;
  /** Cost in C-Bills */
  cost: number;
  /** Battle value */
  battleValue: number;
}

export interface BattleMechArmorValidationContext {
  /** Purchased/allocated armor tonnage supplied by unit state */
  readonly armorTonnage?: number;
  /** Mech configuration (Biped, Quad, Tripod, LAM, QuadVee) */
  readonly configuration?: MechConfiguration;
  /** Retained unedited source armor tag (e.g. PATCHWORK, PRIMITIVE, INDUSTRIAL) */
  readonly sourceArmorType?: string;
  /** Whether the unit uses patchwork armor */
  readonly hasPatchworkArmor?: boolean;
  /** A patchwork design's source armor: each location's type code and, where stated, tech side. */
  readonly patchworkArmor?: Pick<
    ISerializedArmor,
    'typeByLocation' | 'techBaseByLocation'
  >;
  /** FrankenMek per-location structure donor metadata, when present */
  readonly frankenStructure?: Pick<ISerializedStructure, 'locationTonnage'>;
}

export interface ArmorValidationData extends BattleMechArmorValidationContext {
  /** Total armor points allocated */
  totalArmorPoints: number;
  /** Maximum armor points allowed */
  maxArmorPoints: number;
  /** Per-location armor allocation */
  armorByLocation: IArmorByLocation;
}

export type MechValidatableUnit = IValidatableUnit &
  BattleMechArmorValidationContext;

export interface EquipmentValidationData {
  /** Per-location critical slot usage */
  slotsByLocation: ISlotsByLocation;
  equipmentSlotIssues: readonly ICriticalSlotIssue[];
  mountedEquipment: IValidatableUnit['mountedEquipment'];
  equipmentCatalog: IValidatableUnit['equipmentCatalog'];
}

export interface StructureValidationData {
  /** Engine type */
  engineType: string;
  /** Engine rating */
  engineRating: number;
  /** Gyro type */
  gyroType: string;
  /** Cockpit type */
  cockpitType: string;
  /** Internal structure type */
  internalStructureType: string;
  armorType?: string;
  techBaseMode?: TechBaseMode;
  /** Heat sink count */
  heatSinkCount: number;
  /** Heat sink type */
  heatSinkType: string;
}

export interface WeightValidationData {
  /** Total weight allocated by all components and equipment */
  allocatedWeight: number;
  /** Maximum weight allowed (tonnage) */
  maxWeight: number;
  /** Structural weight (engine, gyro, structure, cockpit, heat sinks, armor) */
  structuralWeight: number;
  /** Equipment weight */
  equipmentWeight: number;
  /** Remaining weight capacity */
  remainingWeight: number;
  /** Whether weight is within limits */
  isValid: boolean;
}
