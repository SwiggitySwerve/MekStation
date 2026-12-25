import type { EngineType } from '@/types/construction/EngineType';
import type { IUnitTechBaseIdentity } from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';
import type { WeightClass } from '@/types/enums/WeightClass';
import type { IEquipmentItem } from '@/types/equipment';
import type { ITransportBay } from '@/types/unit/CapitalShipInterfaces';
import type {
  ICarriedQuirks,
  ICarriedQuirkActions,
} from '@/types/unit/CarriedQuirks';
import type { IUnitPublicationSource } from '@/types/unit/UnitPublication';
import type { StoreEquipmentCollectionActions } from '@/unit-editor/equipmentStoreActions';
/**
 * Aerospace State Interface
 *
 * Defines the complete state for aerospace fighters, conventional fighters
 * and small craft.
 * Parallels VehicleState but with aerospace-specific properties.
 * Extended by add-aerospace-construction with fuel tonnage, fuel points,
 * heat sink pool, sub-type discriminant, and crew fields.
 */
import type { UnitIdentityActions } from '@/unit-editor/unitStoreIdentityActions';

import { aerospaceStructuralIntegrity } from '@/services/conversion/BlkParserService.helpers';
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { HeatSinkType } from '@/types/construction/HeatSinkType';
import { AerospaceLocation } from '@/types/construction/UnitLocation';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { EquipmentCategory } from '@/types/equipment';
import {
  AerospaceCockpitType,
  AerospaceEngineType,
  AerospaceSubType,
  type IAerospaceMountedEquipment,
  type ISmallCraftCrew,
} from '@/types/unit/AerospaceInterfaces';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  makeSmallCraftCrew,
  minSmallCraftCrew,
} from '@/utils/construction/aerospace/crewCalculations';
import {
  aerospaceEngineRatingForDesign,
  aerospaceEngineTypeForEngine,
  aerospaceSafeThrustForRating,
  engineTypeForAerospaceEngine,
  type AerospaceDesignRatingInput,
} from '@/utils/construction/aerospace/engineRating';
import {
  calculateFuelPoints,
  minFuelTons,
} from '@/utils/construction/aerospace/fuelCalculations';
import { defaultSI } from '@/utils/construction/aerospace/siCalculations';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import { getAerospaceWeightClass } from '@/utils/construction/aerospace/weightClass';
import { bareMountId } from '@/utils/construction/equipmentBV/sourceLookupAliases';
import { calculateHeatDissipation } from '@/utils/construction/heatSinkCalculations';
import { generateUUID } from '@/utils/uuid';

import type { IUnitSaveMetadata } from './unitSaveState';

// =============================================================================
// Aerospace Armor Allocation
// =============================================================================

/**
 * Aerospace armor allocation by arc
 */
export interface IAerospaceArmorAllocation {
  /** Index signature for dynamic access */
  [key: string]: number;

  /** Nose armor points */
  [AerospaceLocation.NOSE]: number;
  /** Left wing armor points */
  [AerospaceLocation.LEFT_WING]: number;
  /** Right wing armor points */
  [AerospaceLocation.RIGHT_WING]: number;
  /** Aft armor points */
  [AerospaceLocation.AFT]: number;
}

export function createEmptyAerospaceArmorAllocation(): IAerospaceArmorAllocation {
  return {
    [AerospaceLocation.NOSE]: 0,
    [AerospaceLocation.LEFT_WING]: 0,
    [AerospaceLocation.RIGHT_WING]: 0,
    [AerospaceLocation.AFT]: 0,
  };
}

export function getTotalAerospaceArmor(
  allocation: IAerospaceArmorAllocation,
): number {
  return (
    (allocation[AerospaceLocation.NOSE] || 0) +
    (allocation[AerospaceLocation.LEFT_WING] || 0) +
    (allocation[AerospaceLocation.RIGHT_WING] || 0) +
    (allocation[AerospaceLocation.AFT] || 0)
  );
}

export function createAerospaceMountedEquipment(
  item: IEquipmentItem,
  instanceId: string,
  location?: AerospaceLocation,
): IAerospaceMountedEquipment {
  return {
    id: instanceId,
    equipmentId: bareMountId(
      item.id,
      item.category === EquipmentCategory.AMMUNITION,
    ),
    name: item.name,
    location: location ?? AerospaceLocation.NOSE,
    linkedAmmoId: undefined,
  };
}

// =============================================================================
// Aerospace State Interface
// =============================================================================

/**
 * Complete state for a single aerospace fighter
 */
export interface AerospaceState
  extends
    IUnitSaveMetadata,
    IUnitTechBaseIdentity,
    IUnitPublicationSource,
    ICarriedQuirks {
  // =========================================================================
  // Identity
  // =========================================================================

  /** Unique aerospace identifier */
  readonly id: string;

  /** Display name (chassis + variant) */
  name: string;

  /** Base chassis name */
  chassis: string;

  /** Model/variant designation */
  model: string;

  /** Master Unit List ID (-1 for custom) */
  mulId: string;

  /** Introduction year */
  year: number;

  /** Rules level */
  rulesLevel: RulesLevel;

  /** Aerospace tonnage (typically 5-100 tons) */
  tonnage: number;

  /** Weight class (derived from tonnage) */
  readonly weightClass: WeightClass;

  /** Tech base */
  readonly techBase: TechBase;

  // =========================================================================
  // Unit Type & Configuration
  // =========================================================================

  /** Unit type (Aerospace, Conventional Fighter or Small Craft) */
  readonly unitType:
    | UnitType.AEROSPACE
    | UnitType.CONVENTIONAL_FIGHTER
    | UnitType.SMALL_CRAFT;

  /**
   * Aerospace construction sub-type discriminant.
   * Drives tonnage range, engine legality, arc shape, and crew rules.
   */
  aerospaceSubType: AerospaceSubType;

  /**
   * FixedWingSupport source (a conventional-fighter sub-type here). Its SI is
   * safe thrust alone (FixedWingSupport.java:135-138).
   */
  isFixedWingSupport?: boolean;
  structuralTechRating?: number;
  engineTechRating?: number;
  /** FixedWingSupport armor tech rating index A=0..F=5 (BLKFixedWingSupportFile.java:139-142). */
  armorTechRating?: number;
  /** Omni FixedWingSupport base-chassis fire-control tonnage (BLKFixedWingSupportFile.java:170-172). */
  baseChassisFireConWeight?: number;
  /** OmniFighter pod-mounted heat sinks (BLKAeroSpaceFighterFile.java:96-98). */
  omniPodHeatSinks?: number;
  /** ConventionalFighter VSTOL airframe flag (BLKConvFighterFile.java:165-167; TestAero.java:473-480). */
  vstol?: boolean;
  /** Primitive craft original build year (Entity.java:17917-17922). */
  originalBuildYear?: number;
  /** SmallCraft civilian (0) vs military (1) design type (Aero.java:437-439). */
  designType?: 0 | 1;

  /** Motion type (Aerodyne for fighters; small craft may be Spheroid) */
  motionType: AerospaceMotionType;

  /** Is this an OmniFighter */
  isOmni: boolean;

  // =========================================================================
  // Engine & Movement
  // =========================================================================

  /** Engine type (legacy EngineType enum retained for UI compatibility) */
  engineType: EngineType;

  /**
   * Aerospace engine type used for construction calculations.
   * Kept separate from engineType to avoid breaking existing UI bindings.
   */
  aerospaceEngineType: AerospaceEngineType;

  /** Engine rating */
  engineRating: number;

  /** Safe thrust */
  safeThrust: number;

  /** Max thrust (ceil(safeThrust × 1.5)) */
  readonly maxThrust: number;

  /** Authored fighter mass or the derived support charge, unavailable without a known rate. */
  fuelTons: number | undefined;

  /** Authored integer points on a support aircraft, derived from mass on a fighter. */
  readonly fuelPoints: number;

  // =========================================================================
  // Structure & Cockpit
  // =========================================================================

  /**
   * Structural integrity. Fighters derive it from tonnage and safe thrust
   * (aerospaceStructuralIntegrity); small craft keep an explicit value.
   */
  structuralIntegrity: number;

  /** Cockpit type */
  cockpitType: AerospaceCockpitType;

  /**
   * Total heat sinks installed (engine-free baseline = 10).
   * Sinks above 10 cost 1 ton each.
   */
  heatSinks: number;

  /**
   * Heat sink pool: total dissipation capacity.
   * SHS: heatSinks × 1; DHS: heatSinks × 2.
   */
  readonly heatSinkPool: number;

  /** Double heat sinks */
  doubleHeatSinks: boolean;

  // =========================================================================
  // Armor
  // =========================================================================

  /** Armor type */
  armorType: ArmorTypeEnum;
  /** Native SmallCraft armor identity; absent legacy drafts retain their explicit type. */
  smallCraftArmorType?: string;
  /** Explicit equipment side for native Standard Aerospace armor (code 41). */
  smallCraftArmorTechBase?: TechBase;
  /** Native patchwork type codes by contract arc; points stay in armorAllocation. */
  armorTypeByArc?: Readonly<Record<string, number>>;
  /**
   * FixedWingSupport uniform BAR material flag (distinguishes installed BAR
   * armor from non-BAR Standard armor that may also carry a protection rating).
   * Omitted on non-FWS and legacy states.
   */
  usesBarArmor?: boolean;
  /** Source support-aircraft Barrier Armor Rating (protection), independent of material. */
  barRating?: number;
  /**
   * Installed FixedWingSupport BAR material rating (2..10) when it differs from
   * `barRating` or when `barRating` is absent (BLKFile.java:484-532).
   */
  barMaterialRating?: number;

  /** Total armor tonnage allocated */
  armorTonnage: number;

  /** Per-arc armor allocation */
  armorAllocation: IAerospaceArmorAllocation;

  // =========================================================================
  // Special Features
  // =========================================================================

  /** Has bomb bay */
  hasBombBay: boolean;

  /** Bomb capacity (tons) */
  bombCapacity: number;

  /** Has reinforced cockpit */
  hasReinforcedCockpit: boolean;

  /** Has ejection seat */
  hasEjectionSeat: boolean;

  /**
   * Crew configuration (small craft only; null for ASF and CF).
   * Drives quarters tonnage in the weight breakdown.
   */
  crew: ISmallCraftCrew | null;

  /** Transport bays (BLK transporters other than quarters) */
  bays?: readonly ITransportBay[];

  /** Raw BLK transporter declarations retaining quarters classes, bay subtypes, and :omni markers (BLKFile.java:1547-1580). */
  transporters?: readonly string[];

  /** SmallCraft lifeboats (7t each; TestSmallCraft.java:430). */
  lifeBoats?: number;

  /** SmallCraft escape pods (7t each; TestSmallCraft.java:430). */
  escapePods?: number;

  // =========================================================================
  // Equipment
  // =========================================================================

  /** Mounted equipment on the aerospace */
  equipment: readonly IAerospaceMountedEquipment[];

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
// Aerospace Store Actions
// =============================================================================

/**
 * Actions available on an aerospace store
 */
export interface AerospaceActions
  extends
    UnitIdentityActions<AerospaceState>,
    ICarriedQuirkActions,
    StoreEquipmentCollectionActions<AerospaceLocation> {
  // Chassis & sub-type
  setTonnage: (tonnage: number) => void;
  setSupportRating: (
    field:
      | 'barRating'
      | 'barMaterialRating'
      | 'structuralTechRating'
      | 'engineTechRating'
      | 'armorTechRating',
    value: number | undefined,
  ) => void;
  setBaseChassisFireConWeight: (weight: number | undefined) => void;
  setIsOmni: (isOmni: boolean) => void;
  /** Set the aerospace sub-type (ASF / CF / SmallCraft) */
  setAerospaceSubType: (subType: AerospaceSubType) => void;

  // Engine & Movement
  setEngineType: (type: EngineType) => void;
  /** Set the aerospace-canonical engine type used for construction calculations */
  setAerospaceEngineType: (type: AerospaceEngineType) => void;
  setEngineRating: (rating: number) => void;
  setSafeThrust: (thrust: number) => void;
  /** Set fuel tonnage; recomputes fuelPoints automatically */
  setFuelTons: (tons: number) => void;
  /** Enter the exact native quantity on fixed-wing support aircraft. */
  setFuelPoints: (points: number) => void;

  // Structure & Cockpit
  setStructuralIntegrity: (si: number) => void;
  setCockpitType: (type: AerospaceCockpitType) => void;
  setHeatSinks: (count: number) => void;
  setDoubleHeatSinks: (value: boolean) => void;

  // Crew (small craft only)
  /** Set crew configuration; pass null to clear (ASF/CF) */
  setCrew: (crew: ISmallCraftCrew | null) => void;

  // Armor
  setArmorType: (type: ArmorTypeEnum) => void;
  setArmorTonnage: (tonnage: number) => void;
  setArcArmor: (arc: AerospaceLocation, points: number) => void;
  autoAllocateArmor: () => void;
  clearAllArmor: () => void;

  // Special Features
  setHasBombBay: (value: boolean) => void;
  setBombCapacity: (capacity: number) => void;
  setReinforcedCockpit: (value: boolean) => void;
  setEjectionSeat: (value: boolean) => void;

  // Equipment
  updateEquipmentArc: (instanceId: string, arc: AerospaceLocation) => void;

  // Metadata
  markModified: (modified?: boolean) => void;
}

/**
 * Combined aerospace store type
 */
export type AerospaceStore = AerospaceState & AerospaceActions;

export type AerospaceStoreSet = (
  partial:
    | Partial<AerospaceStore>
    | ((state: AerospaceStore) => Partial<AerospaceStore>),
) => void;

// =============================================================================
// Factory Helpers
// =============================================================================

/**
 * Options for creating a new aerospace unit
 */
export interface CreateAerospaceOptions {
  id?: string;
  name: string;
  tonnage: number;
  techBase: TechBase;
  isConventional?: boolean;
  safeThrust?: number;
  isSmallCraft?: boolean;
  isFixedWingSupport?: boolean;
}

/**
 * Heat dissipation capacity of the unit's sinks, via the shared per-sink rule
 * (MegaMek Aero.getHeatCapacity: activeSinks × (heatType + 1)).
 */
export const aerospaceHeatSinkPool = (
  heatSinks: number,
  doubleHeatSinks: boolean,
): number =>
  calculateHeatDissipation(
    doubleHeatSinks ? HeatSinkType.DOUBLE_IS : HeatSinkType.SINGLE,
    heatSinks,
  );

/**
 * Unit type for an aerospace Sub-Type, matching MegaMek's entity types:
 * AeroSpaceFighter → ETYPE_AEROSPACE_FIGHTER, ConvFighter → ETYPE_CONV_FIGHTER,
 * SmallCraft → ETYPE_SMALL_CRAFT (megamek/common/units/*.java getEntityType).
 */
export function unitTypeForAerospaceSubType(
  subType: AerospaceSubType,
): AerospaceState['unitType'] {
  if (subType === AerospaceSubType.SMALL_CRAFT) return UnitType.SMALL_CRAFT;
  if (subType === AerospaceSubType.CONVENTIONAL_FIGHTER)
    return UnitType.CONVENTIONAL_FIGHTER;
  return UnitType.AEROSPACE;
}

export const generateAerospaceId = (): string => generateUUID();

export {
  aerospaceEngineRatingForDesign,
  aerospaceEngineTypeForEngine,
  aerospaceSafeThrustForRating,
  engineTypeForAerospaceEngine,
  type AerospaceDesignRatingInput,
};

/**
 * Create default aerospace state
 */
export function createDefaultAerospaceState(
  options: CreateAerospaceOptions,
): AerospaceState {
  const id = options.id ?? generateAerospaceId();
  const now = Date.now();
  const isConventional = options.isConventional ?? false;
  const isSmallCraft = options.isSmallCraft ?? false;
  const isFixedWingSupport = options.isFixedWingSupport ?? false;

  // Default thrust: larger fighters have lower thrust
  const safeThrust =
    options.safeThrust ??
    (options.tonnage <= 30 ? 6 : options.tonnage <= 60 ? 5 : 4);

  const aerospaceSubType = isSmallCraft
    ? AerospaceSubType.SMALL_CRAFT
    : isConventional
      ? AerospaceSubType.CONVENTIONAL_FIGHTER
      : AerospaceSubType.AEROSPACE_FIGHTER;
  const fuelEngine = isConventional
    ? AerospaceEngineType.ICE
    : AerospaceEngineType.FUSION;
  const engineType = engineTypeForAerospaceEngine(fuelEngine, {
    techBase: options.techBase,
  });
  const engineRating = aerospaceEngineRatingForDesign({
    aerospaceSubType,
    isFixedWingSupport,
    tonnage: options.tonnage,
    safeThrust,
    cockpitType: AerospaceCockpitType.STANDARD,
  });

  // Parse name into chassis and model
  const nameParts = options.name.split(' ');
  const defaultChassis = nameParts[0] || 'New Fighter';
  const defaultModel = nameParts.slice(1).join(' ') || '';

  return {
    // Identity
    id,
    name: options.name,
    chassis: defaultChassis,
    model: defaultModel,
    mulId: '-1',
    year: 3025,
    rulesLevel: RulesLevel.STANDARD,
    tonnage: options.tonnage,
    weightClass: getAerospaceWeightClass(options.tonnage, {
      unitType: unitTypeForAerospaceSubType(aerospaceSubType),
      subType: aerospaceSubType,
      isFixedWingSupport,
    }),
    techBase: options.techBase,

    // Unit Type & Configuration
    unitType: unitTypeForAerospaceSubType(aerospaceSubType),
    aerospaceSubType,
    ...(isFixedWingSupport ? { isFixedWingSupport: true } : {}),
    motionType: AerospaceMotionType.AERODYNE,
    isOmni: false,

    // Engine & Movement
    engineType,
    aerospaceEngineType: fuelEngine,
    engineRating,
    safeThrust,
    maxThrust: calculateMaxThrust(safeThrust),
    fuelTons: isFixedWingSupport ? undefined : minFuelTons(aerospaceSubType),
    fuelPoints: isFixedWingSupport
      ? 0
      : calculateFuelPoints(minFuelTons(aerospaceSubType), fuelEngine),

    // Structure & Cockpit
    // Small craft keep an explicit SI; a new one starts at the free value.
    structuralIntegrity: aerospaceStructuralIntegrity({
      aerospaceSubType,
      isFixedWingSupport,
      tonnage: options.tonnage,
      safeThrust,
      structuralIntegrity: defaultSI(options.tonnage),
    }),
    cockpitType: AerospaceCockpitType.STANDARD,
    heatSinks: 10, // Default 10 heat sinks
    heatSinkPool: aerospaceHeatSinkPool(10, false),
    doubleHeatSinks: false,

    // Armor
    armorType: ArmorTypeEnum.STANDARD,
    armorTonnage: 0,
    armorAllocation: createEmptyAerospaceArmorAllocation(),

    // Special Features
    hasBombBay: false,
    bombCapacity: 0,
    hasReinforcedCockpit: false,
    hasEjectionSeat: true, // Most fighters have ejection seats
    crew: isSmallCraft
      ? makeSmallCraftCrew(minSmallCraftCrew(options.tonnage), 0, 0)
      : null,

    // Equipment
    equipment: [],

    // Metadata
    isModified: true,
    createdAt: now,
    lastModifiedAt: now,
  };
}
