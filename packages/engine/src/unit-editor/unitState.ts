import type { IMechBVContext } from '@/services/construction/editableMechProjection';
import type { IArmorAllocation } from '@/types/construction/ArmorAllocation';
import type { MovementEnhancementType } from '@/types/construction/MovementEnhancement';
import type { IEquipmentItem } from '@/types/equipment';
import type { IMountedEquipmentInstance } from '@/types/equipment/MountedEquipment';
import type { IMechCrewSeat } from '@/types/pilot/MechCrewSeats';
import type { IUnitDefinitionReference } from '@/types/unit/UnitDefinition';
import type { IUnrecoveredCriticalSlot } from '@/types/unit/UnitLoadDiagnostics';
/**
 * Unit State Interface
 *
 * Defines the complete state for a single unit.
 * This is the shape of data stored in each isolated unit store.
 */
import type {
  ISerializedFluff,
  ISerializedStructure,
} from '@/types/unit/UnitSerialization';
import type {
  ArmActuatorPart,
  ArmLocation,
} from '@/utils/construction/armActuators';
import type { ArmActuatorConfig } from '@/utils/construction/slotOperations/topology';
import type { SourceRulesLevel } from '@/utils/construction/unitTechnologyDecoder';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { CockpitType } from '@/types/construction/CockpitType';
import { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import { EngineType } from '@/types/construction/EngineType';
import { GyroType } from '@/types/construction/GyroType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { InternalStructureType } from '@/types/construction/InternalStructureType';
import {
  LAMMode,
  QuadVeeMode,
} from '@/types/construction/MechConfigurationSystem';
import {
  TechBaseMode,
  type IComponentTechBases,
  createDefaultComponentTechBases,
} from '@/types/construction/TechBaseConfiguration';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { TechBase } from '@/types/enums/TechBase';
import { MechConfiguration, UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  getMaxTotalArmor,
  calculateArmorWeight,
  calculateArmorPoints,
  calculateOptimalArmorAllocation,
  type ArmorAllocationResult,
} from '@/utils/construction/armorCalculations';
import { calculateEngineRating } from '@/utils/construction/engineCalculations';
import { JumpJetType } from '@/utils/construction/movementCalculations';
import { generateUUID } from '@/utils/uuid';

import type {
  AddEquipmentAtLocationResult,
  UnitEquipmentActions,
} from './unitEquipmentTypes';
import type { ILibrarySaveReceipt } from './unitSaveState';

import { MECH_DESIGN_YEAR } from './unitTemplates';

// =============================================================================
// Armor Allocation Types
// =============================================================================

/**
 * Convert ArmorAllocationResult from calculation utility to IArmorAllocation format
 * Maps the flat result structure to the keyed interface used in unit state
 */
export function armorResultToAllocation(
  result: ArmorAllocationResult,
): IArmorAllocation {
  return {
    // Universal locations
    [MechLocation.HEAD]: result.head,
    [MechLocation.CENTER_TORSO]: result.centerTorsoFront,
    centerTorsoRear: result.centerTorsoRear,
    [MechLocation.LEFT_TORSO]: result.leftTorsoFront,
    leftTorsoRear: result.leftTorsoRear,
    [MechLocation.RIGHT_TORSO]: result.rightTorsoFront,
    rightTorsoRear: result.rightTorsoRear,
    // Biped/Tripod/LAM locations
    [MechLocation.LEFT_ARM]: result.leftArm,
    [MechLocation.RIGHT_ARM]: result.rightArm,
    [MechLocation.LEFT_LEG]: result.leftLeg,
    [MechLocation.RIGHT_LEG]: result.rightLeg,
    // Tripod-specific
    [MechLocation.CENTER_LEG]: result.centerLeg,
    // Quad/QuadVee-specific
    [MechLocation.FRONT_LEFT_LEG]: result.frontLeftLeg,
    [MechLocation.FRONT_RIGHT_LEG]: result.frontRightLeg,
    [MechLocation.REAR_LEFT_LEG]: result.rearLeftLeg,
    [MechLocation.REAR_RIGHT_LEG]: result.rearRightLeg,
  };
}

export { getTotalAllocatedArmor } from '@/types/construction/ArmorAllocation';

// =============================================================================
// Selection Memory Types
// =============================================================================

/**
 * Memory entry for a single component's selections per tech base
 * Stores the last selected value for each tech base
 * Uses TechBase enum values as keys for type safety
 */
export type ITechBaseMemory<T> = {
  [key in TechBase]?: T;
};

/**
 * Memory of component selections per tech base
 * Used to restore previous selections when switching tech bases
 */
export interface ISelectionMemory {
  engine: ITechBaseMemory<EngineType>;
  gyro: ITechBaseMemory<GyroType>;
  structure: ITechBaseMemory<InternalStructureType>;
  cockpit: ITechBaseMemory<CockpitType>;
  heatSink: ITechBaseMemory<HeatSinkType>;
  armor: ITechBaseMemory<ArmorTypeEnum>;
}

/**
 * Create an empty selection memory object
 */
export function createEmptySelectionMemory(): ISelectionMemory {
  return {
    engine: {},
    gyro: {},
    structure: {},
    cockpit: {},
    heatSink: {},
    armor: {},
  };
}

// =============================================================================
// Mounted Equipment Types
// =============================================================================

// =============================================================================
// Unit State Interface
// =============================================================================

/**
 * Complete state for a single unit
 *
 * This interface contains ALL configuration data for one unit.
 * Each unit has its own isolated store containing this state.
 */
export interface UnitState {
  readonly bvContext?: IMechBVContext;
  /** Design quirk ids as a unit file holds them. */
  quirks?: readonly string[];
  /** Weapon quirks of an older save that names no slot, by weapon name. */
  namedWeaponQuirks?: Readonly<Record<string, readonly string[]>>;
  /** Loader-owned loss notice; excluded from design, replay and edit fingerprints. */
  readonly unrecoveredCriticalSlots?: readonly IUnrecoveredCriticalSlot[];
  /** Loader-owned source equipment names that failed identity resolution (MtfFile.java:1193,1239; Entity.java:710). */
  readonly failedEquipment?: readonly string[];
  /** Optional actuators omitted by the source design; absence keeps standard arms. */
  armActuators?: ArmActuatorConfig;
  // =========================================================================
  // Identity (MegaMekLab format)
  // =========================================================================

  /** Unique unit identifier */
  readonly id: string;

  /** Display name (derived from chassis + model, kept for compatibility) */
  name: string;

  /** Base chassis name (e.g., "Atlas", "Timber Wolf") */
  chassis: string;

  /** Clan name / alternate designation (optional, e.g., "Mad Cat" for Timber Wolf) */
  clanName: string;

  /** Model/variant designation (e.g., "AS7-D", "Prime") */
  model: string;

  /** Master Unit List ID (-1 for custom units, can include hyphens) */
  mulId: string;
  /** Originating definition retained across draft and library round trips. */
  readonly sourceDefinition?: IUnitDefinitionReference;

  /** Last confirmed library save/load, independent of original provenance. */
  librarySave?: ILibrarySaveReceipt;

  /** Combat role metadata carried by canonical/custom unit payloads. */
  role?: string;

  /** Optional descriptive text carried by canonical/custom unit payloads. */
  fluff?: ISerializedFluff;

  /** Authored Tripod/QuadVee crew seats; absent when none were assigned. */
  crewSeats?: readonly IMechCrewSeat[];

  /** Introduction year */
  year: number;

  /** Positive original build year preserved from native source (`original era:`, MtfFile.java:335-341; Entity.java:351,17917-17926). */
  readonly originalBuildYear?: number;

  /** Rules level for filtering available equipment */
  rulesLevel: RulesLevel;

  /** Unit tonnage (editable) */
  tonnage: number;

  /** Base tech base for the unit */
  readonly techBase: TechBase;

  // =========================================================================
  // Configuration
  // =========================================================================

  /** Unit type (BattleMech, Vehicle, etc.) */
  readonly unitType: UnitType;

  /** Mech configuration (Biped, Quad, etc.) */
  configuration: MechConfiguration;

  /** Current LAM operating mode (only relevant for LAM configuration) */
  lamMode: LAMMode;
  /** Native conversion subtype; omitted legacy sources use standard LAM mass. */
  lamType?: string;

  /** Current QuadVee operating mode (only relevant for QuadVee configuration) */
  quadVeeMode: QuadVeeMode;

  /** Whether this is an OmniMech */
  isOmni: boolean;

  /**
   * Number of heat sinks permanently fixed to the OmniMech chassis.
   * These cannot be removed when switching configurations.
   * Only relevant when isOmni is true.
   * -1 indicates not set (use engine integral heat sinks as default).
   */
  baseChassisHeatSinks: number;

  /** Tech base mode: inner_sphere, clan, or mixed */
  techBaseMode: TechBaseMode;

  /** Per-component tech base settings (used when techBaseMode is 'mixed') */
  componentTechBases: IComponentTechBases;

  /** Memory of component selections per tech base for restoration */
  selectionMemory: ISelectionMemory;

  // =========================================================================
  // Component Selections
  // =========================================================================

  /** Engine type */
  engineType: EngineType;

  /** Engine rating */
  engineRating: number;

  /** Gyro type */
  gyroType: GyroType;

  /** Internal structure type */
  internalStructureType: InternalStructureType;
  /** Explicit donor facts; map absence retains global structure calculations. */
  frankenStructure?: ISerializedStructure;

  /** Cockpit type */
  cockpitType: CockpitType;

  /** Heat sink type */
  heatSinkType: HeatSinkType;

  /** Number of heat sinks */
  heatSinkCount: number;

  /** Armor type */
  armorType: ArmorTypeEnum;

  /** Armor tonnage allocated (user-set) */
  armorTonnage: number;

  /** Per-location armor allocation */
  armorAllocation: IArmorAllocation;

  /** Movement enhancement (MASC, TSM, etc.) or null for none */
  enhancement: MovementEnhancementType | null;

  /** Jump movement points (number of jump jets) */
  jumpMP: number;

  /** Type of jump jets installed */
  jumpJetType: JumpJetType;

  // =========================================================================
  // Equipment
  // =========================================================================

  /** Mounted equipment on the unit */
  equipment: readonly IMountedEquipmentInstance[];

  // =========================================================================
  // Metadata
  // =========================================================================

  /** Has unsaved changes */
  isModified: boolean;

  /** Creation timestamp */
  readonly createdAt: number;

  /** Last modified timestamp */
  lastModifiedAt: number;
}

// =============================================================================
// Unit Store Actions
// =============================================================================

/**
 * Actions available on a unit store
 */
export interface UnitActions {
  // Identity
  setName: (name: string) => void;
  setChassis: (chassis: string) => void;
  setClanName: (clanName: string) => void;
  setModel: (model: string) => void;
  setMulId: (mulId: string) => void;
  setYear: (year: number) => void;
  setRulesLevel: (rulesLevel: RulesLevel) => void;
  /** The level picked in the editor, which may be the loaded Unofficial. */
  pickRulesLevel: (choice: SourceRulesLevel) => void;
  setRole: (role: string) => void;
  updateFluff: (patch: Partial<ISerializedFluff>) => void;

  // Crew seats (Tripod and QuadVee only)
  setCrewSeat: (seat: IMechCrewSeat) => void;
  clearCrewSeat: (slotIndex: number) => void;

  // Chassis
  setTonnage: (tonnage: number) => void;
  setConfiguration: (configuration: MechConfiguration) => void;
  setIsOmni: (isOmni: boolean) => void;
  /** Start or end a FrankenMek; refused where the rules do not allow one. */
  setFrankenMek: (frankenMek: boolean) => void;
  /** Set the tonnage of the 'Mech a location came from. */
  setFrankenDonorTonnage: (location: MechLocation, tonnage: number) => void;

  // Mode switching (for transforming units)
  /** Set LAM operating mode (only applies to LAM configuration) */
  setLAMMode: (mode: LAMMode) => void;
  /** Set QuadVee operating mode (only applies to QuadVee configuration) */
  setQuadVeeMode: (mode: QuadVeeMode) => void;

  // OmniMech-specific
  /** Set the number of heat sinks fixed to the base chassis */
  setBaseChassisHeatSinks: (count: number) => void;
  /** Remove all pod-mounted equipment, preserving fixed equipment */
  resetChassis: () => void;
  /** Set whether a specific equipment instance is pod-mounted */
  setEquipmentPodMounted: (instanceId: string, isPodMounted: boolean) => void;

  // Tech base
  setTechBaseMode: (mode: TechBaseMode) => void;
  setComponentTechBase: (
    component: keyof IComponentTechBases,
    techBase: TechBase,
  ) => void;
  setAllComponentTechBases: (techBases: IComponentTechBases) => void;

  // Components
  setEngineType: (type: EngineType) => void;
  setEngineRating: (rating: number) => void;
  setGyroType: (type: GyroType) => void;
  setInternalStructureType: (type: InternalStructureType) => void;
  setCockpitType: (type: CockpitType) => void;
  addQuirk: (catalogId: string) => void;
  removeQuirk: (index: number) => void;
  addWeaponQuirk: (instanceId: string, catalogId: string) => void;
  removeWeaponQuirk: (owner: string, index: number) => void;
  setArmActuator: (
    location: ArmLocation,
    part: ArmActuatorPart,
    installed: boolean,
  ) => void;
  setHeatSinkType: (type: HeatSinkType) => void;
  setHeatSinkCount: (count: number) => void;
  setArmorType: (type: ArmorTypeEnum) => void;
  setEnhancement: (enhancement: MovementEnhancementType | null) => void;
  setJumpMP: (jumpMP: number) => void;
  setJumpJetType: (type: JumpJetType) => void;

  // Armor allocation
  setArmorTonnage: (tonnage: number) => void;
  setLocationArmor: (
    location: MechLocation,
    front: number,
    rear?: number,
  ) => void;
  autoAllocateArmor: () => void;
  maximizeArmor: () => void;
  clearAllArmor: () => void;

  // Equipment
  addEquipment: (item: IEquipmentItem) => string;
  addEquipmentAtLocation: (
    item: IEquipmentItem,
    location: MechLocation,
  ) => AddEquipmentAtLocationResult;
  removeEquipment: (instanceId: string) => void;
  updateEquipmentLocation: UnitEquipmentActions['updateEquipmentLocation'];
  bulkUpdateEquipmentLocations: UnitEquipmentActions['bulkUpdateEquipmentLocations'];
  clearEquipmentLocation: (instanceId: string) => void;
  setEquipmentRearMounted: (instanceId: string, isRearMounted: boolean) => void;
  linkAmmo: (
    weaponInstanceId: string,
    ammoInstanceId: string | undefined,
  ) => void;
  clearAllEquipment: () => void;

  // Metadata
  markModified: (modified?: boolean) => void;
}

/**
 * Combined unit store type
 */
export type UnitStore = UnitState & UnitActions;

// =============================================================================
// Factory Helpers
// =============================================================================

/**
 * Options for creating a new unit
 */
export interface CreateUnitOptions {
  id?: string;
  name: string;
  tonnage: number;
  techBase: TechBase;
  walkMP?: number;
  year?: number;
}

/**
 * Generate a unique unit ID using UUID v4
 * UUIDs enable multi-user support and shareable unit URLs
 */
export function generateUnitId(): string {
  return generateUUID();
}

/**
 * Default armor percentage for new units (70% of max)
 */
const DEFAULT_ARMOR_PERCENTAGE = 0.7;

/**
 * Create default unit state
 */
export function createDefaultUnitState(options: CreateUnitOptions): UnitState {
  const id = options.id ?? generateUnitId();
  const now = Date.now();
  const walkMP = options.walkMP ?? 4;
  const engineRating = calculateEngineRating(options.tonnage, walkMP);
  const techBaseMode: TechBaseMode =
    options.techBase === TechBase.CLAN
      ? TechBaseMode.CLAN
      : TechBaseMode.INNER_SPHERE;

  // Parse name into chassis and model if possible
  const nameParts = options.name.split(' ');
  const defaultChassis = nameParts[0] || 'New Mech';
  const defaultModel = nameParts.slice(1).join(' ') || '';

  // Calculate default armor (70% of max, optimally allocated)
  const configuration = MechConfiguration.BIPED; // Default configuration
  const maxArmorPoints = getMaxTotalArmor(options.tonnage, configuration);
  const targetArmorPoints = Math.floor(
    maxArmorPoints * DEFAULT_ARMOR_PERCENTAGE,
  );
  const armorTonnage = calculateArmorWeight(
    targetArmorPoints,
    ArmorTypeEnum.STANDARD,
  );
  const actualArmorPoints = calculateArmorPoints(
    armorTonnage,
    ArmorTypeEnum.STANDARD,
  );
  const allocationResult = calculateOptimalArmorAllocation(
    actualArmorPoints,
    options.tonnage,
    configuration,
  );
  const armorAllocation = armorResultToAllocation(allocationResult);

  return {
    // Identity (MegaMekLab format)
    id,
    name: options.name,
    chassis: defaultChassis,
    clanName: '',
    model: defaultModel,
    mulId: '-1', // -1 for custom units
    role: '',
    fluff: {},
    year: options.year ?? MECH_DESIGN_YEAR.initial,
    rulesLevel: RulesLevel.STANDARD,
    tonnage: options.tonnage,
    techBase: options.techBase,

    // Configuration
    unitType: UnitType.BATTLEMECH,
    configuration,
    lamMode: LAMMode.MECH, // Default to Mech mode for LAMs
    quadVeeMode: QuadVeeMode.MECH, // Default to Mech mode for QuadVees
    isOmni: false,
    baseChassisHeatSinks: -1, // -1 = not set, use engine integral heat sinks
    techBaseMode,
    componentTechBases: createDefaultComponentTechBases(options.techBase),
    selectionMemory: createEmptySelectionMemory(),
    unrecoveredCriticalSlots: [],

    // Components
    engineType: EngineType.STANDARD,
    engineRating,
    gyroType: GyroType.STANDARD,
    internalStructureType: InternalStructureType.STANDARD,
    cockpitType: CockpitType.STANDARD,
    heatSinkType: HeatSinkType.SINGLE,
    heatSinkCount: 10,
    armorType: ArmorTypeEnum.STANDARD,
    armorTonnage,
    armorAllocation,
    enhancement: null,
    jumpMP: 0,
    jumpJetType: JumpJetType.STANDARD,

    // Equipment
    equipment: [],

    // Metadata
    isModified: true,
    createdAt: now,
    lastModifiedAt: now,
  };
}
