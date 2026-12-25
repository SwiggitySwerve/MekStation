import type { IUnitTechBaseIdentity } from '@/types/construction/TechBaseConfiguration';
import type { TechBase } from '@/types/enums/TechBase';
import type {
  ICarriedQuirks,
  ICarriedQuirkActions,
} from '@/types/unit/CarriedQuirks';
import type { IUnitPublicationSource } from '@/types/unit/UnitPublication';
import type {
  TurretType,
  ITurretConfiguration,
  IVehicleMountedEquipment,
  IVehicleAllowanceSourceContext,
} from '@/types/unit/VehicleInterfaces';
import type { StoreEquipmentActions } from '@/unit-editor/equipmentStoreActions';
/**
 * Vehicle State Interface
 *
 * Defines the complete state for a single vehicle (combat vehicle, VTOL, or support vehicle).
 * Parallels the UnitState interface for BattleMechs but with vehicle-specific properties.
 */
import type { UnitIdentityActions } from '@/unit-editor/unitStoreIdentityActions';

import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import {
  EngineType,
  type VehicleEngineType,
} from '@/types/construction/EngineType';
import {
  VehicleLocation,
  VTOLLocation,
  type SuperHeavyVehicleLocation,
} from '@/types/construction/UnitLocation';
import { RulesLevel } from '@/types/enums/RulesLevel';
import { EquipmentCategory, type IEquipmentItem } from '@/types/equipment';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { getVehicleArmorProfile } from '@/utils/construction/vehicle/armorLimits';
import {
  computeFlankMP,
  computeStoredVehicleEngineRating,
} from '@/utils/construction/vehicle/engine';
import { VehicleStructureType } from '@/utils/construction/vehicle/structure';
import { generateUUID } from '@/utils/uuid';

import type { IUnitSaveMetadata } from './unitSaveState';

// =============================================================================
// Vehicle Armor Allocation
// =============================================================================

/**
 * Vehicle armor allocation by location
 */
export interface IVehicleArmorAllocation {
  /** Index signature for dynamic access */
  [key: string]: number;

  /** Front armor points */
  [VehicleLocation.FRONT]: number;
  /** Left side armor points */
  [VehicleLocation.LEFT]: number;
  /** Right side armor points */
  [VehicleLocation.RIGHT]: number;
  /** Rear armor points */
  [VehicleLocation.REAR]: number;
  /** Primary turret armor points (if turret exists) */
  [VehicleLocation.TURRET]: number;
  /** Secondary turret armor points (if dual turret exists) */
  [VehicleLocation.TURRET_2]: number;
  /** Body/internal armor points (for some vehicle types) */
  [VehicleLocation.BODY]: number;
}

/**
 * VTOL armor allocation (includes rotor)
 */
export interface IVTOLArmorAllocation extends IVehicleArmorAllocation {
  /** Rotor armor points (VTOL only) */
  [VTOLLocation.ROTOR]: number;
}

/**
 * Create empty vehicle armor allocation
 */
export function createEmptyVehicleArmorAllocation(): IVehicleArmorAllocation {
  return {
    [VehicleLocation.FRONT]: 0,
    [VehicleLocation.LEFT]: 0,
    [VehicleLocation.RIGHT]: 0,
    [VehicleLocation.REAR]: 0,
    [VehicleLocation.TURRET]: 0,
    [VehicleLocation.TURRET_2]: 0,
    [VehicleLocation.BODY]: 0,
  };
}

/**
 * Create empty VTOL armor allocation
 */
export function createEmptyVTOLArmorAllocation(): IVTOLArmorAllocation {
  return {
    ...createEmptyVehicleArmorAllocation(),
    [VTOLLocation.ROTOR]: 0,
  };
}

// Compatibility export; construction owns installed-location arithmetic.
export { getTotalVehicleArmor } from '@/utils/construction/vehicle/armor';

// =============================================================================
// Vehicle Mounted Equipment
// =============================================================================

/**
 * Create mounted equipment instance for vehicles
 */
export function createVehicleMountedEquipment(
  item: IEquipmentItem,
  instanceId: string,
  location?: VehicleLocation | VTOLLocation,
  isTurretMounted: boolean = false,
): IVehicleMountedEquipment {
  return {
    id: instanceId,
    equipmentId: item.id,
    name: item.name,
    ...(item.category === EquipmentCategory.AMMUNITION ? { isAmmo: true } : {}),
    location: location ?? VehicleLocation.BODY,
    isRearMounted: false,
    isTurretMounted,
    isSponsonMounted: false,
    linkedAmmoId: undefined,
  };
}

// =============================================================================
// Vehicle State Interface
// =============================================================================

/**
 * Complete state for a single vehicle
 */
export interface VehicleState
  extends
    IVehicleAllowanceSourceContext,
    IUnitSaveMetadata,
    IUnitTechBaseIdentity,
    IUnitPublicationSource,
    ICarriedQuirks {
  // =========================================================================
  // Identity
  // =========================================================================

  /** Unique vehicle identifier */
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

  /** Vehicle tonnage */
  tonnage: number;

  /** Tech base */
  readonly techBase: TechBase;

  // =========================================================================
  // Unit Type & Configuration
  // =========================================================================

  /** Unit type (Vehicle, VTOL, or Support Vehicle) */
  readonly unitType:
    | UnitType.VEHICLE
    | UnitType.VTOL
    | UnitType.SUPPORT_VEHICLE;

  /** Motion type (Wheeled, Tracked, Hover, VTOL, etc.) */
  motionType: GroundMotionType;

  /** Is this an OmniVehicle */
  isOmni: boolean;

  /** Source-declared absence of controls; omitted legacy saves mean standard controls. */
  hasNoControlSystems?: boolean;

  // =========================================================================
  // Engine & Movement
  // =========================================================================

  /** Engine type */
  engineType: VehicleEngineType;

  /** Support-vehicle engine TechRating index (A = 0 to F = 5); omitted means D. */
  engineTechRating?: number;
  structuralTechRating?: number;

  /** Engine rating */
  engineRating: number;

  /** Cruise MP (walk equivalent) */
  cruiseMP: number;

  /** Flank MP (run equivalent) - derived from cruiseMP */
  readonly flankMP: number;

  /**
   * The source's stated jump MP (`movement.jumpMP`), written back as stated;
   * absent when the source states none. The editor has no jump control, and
   * effective jump MP stays with getVehicleJumpMP (stated value or jump jets).
   */
  readonly jumpMP?: number;

  // =========================================================================
  // Turret Configuration
  // =========================================================================

  /** Primary turret configuration (or null if no turret) */
  turret: ITurretConfiguration | null;

  /** Secondary turret (for dual-turret vehicles) */
  secondaryTurret: ITurretConfiguration | null;

  // =========================================================================
  // Armor
  // =========================================================================

  /** Armor type */
  armorType: ArmorTypeEnum;

  /** Total armor tonnage allocated */
  armorTonnage: number;
  usesBarArmor?: boolean;
  armorTechRating?: number;

  /** Per-location armor allocation */
  armorAllocation: IVehicleArmorAllocation | IVTOLArmorAllocation;

  /**
   * Allocation locations the source states, including explicit zeros. A save
   * writes these, the installed turrets and any armored location; the rest of
   * the editor's zero-filled allocation stays absent. Absent for a design with
   * no source, and cleared when the allocation is replaced by a new layout:
   * such a save writes every location.
   */
  readonly sourceArmorLocations?: readonly string[];

  // =========================================================================
  // Special Features
  // =========================================================================

  /** Derived hull tier for the current chassis, motion and tonnage. */
  isSuperheavy: boolean;

  /** Has environmental sealing */
  hasEnvironmentalSealing: boolean;

  /** Has flotation hull */
  hasFlotationHull: boolean;

  /** Is amphibious */
  isAmphibious: boolean;

  /** Has trailer hitch */
  hasTrailerHitch: boolean;

  /** Trailer identity; independent of the installed engine type. */
  isTrailer: boolean;

  // =========================================================================
  // Construction Fields (added by add-vehicle-construction)
  // =========================================================================

  /** Internal structure type */
  structureType: VehicleStructureType;

  /**
   * Required crew, derived from the design (Compute.getFullCrewSize); never an
   * input. Null is unknown: the catalog is not ready or a mount is unresolved.
   */
  crewSize: number | null;

  /** Passenger slots (beyond minimum crew) */
  passengerSlots: number;
  /**
   * Combat vehicle crew seats beyond the required crew (BLK `extra_seats`):
   * 0.5 t, one crew member and one item slot each. `maxExtraCrewSeats` in
   * `construction/vehicle/crew.ts` says who may have them.
   */
  extraCrewSeats: number;
  /** Canonical carrying bays; omitted legacy saves have no represented bays. */
  transporters?: readonly string[];

  /** Support-vehicle fuel allocation in tons (BLK `<fuel>`); omitted when unstated. */
  fuelTonnage?: number;
  /**
   * What a combustion engine burns (BLK `<fuelType>`, a MegaMek `FuelType`
   * name such as `PETROCHEMICALS`); omitted when unstated.
   */
  fuelType?: string;

  /** Explicit support protection (2–10). Null means no authored rating. */
  barRating: number | null;

  /** Installed BAR material if protection is different or absent. */
  barMaterialRating?: number;

  /** Power amplifier weight (tons) — required on ICE/Fuel Cell vehicles with energy weapons */
  powerAmpWeight: number;

  // =========================================================================
  // Equipment
  // =========================================================================

  /** Mounted equipment on the vehicle */
  equipment: readonly IVehicleMountedEquipment[];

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
// Vehicle Store Actions
// =============================================================================

/**
 * Actions available on a vehicle store
 */
export interface VehicleActions
  extends
    UnitIdentityActions<VehicleState>,
    ICarriedQuirkActions,
    StoreEquipmentActions<
      VehicleLocation | VTOLLocation,
      [isTurretMounted?: boolean],
      [isTurretMounted?: boolean]
    > {
  // Chassis
  setTonnage: (tonnage: number) => void;
  setMotionType: (motionType: GroundMotionType) => void;
  setIsOmni: (isOmni: boolean) => void;
  setHasNoControlSystems: (hasNoControlSystems: boolean) => void;

  // Engine & Movement
  setEngineType: (type: VehicleEngineType) => void;
  setEngineRating: (rating: number) => void;
  setCruiseMP: (cruiseMP: number) => void;

  // Turret
  setTurretType: (type: TurretType) => void;
  /** Toggle the secondary turret on/off; off zeros TURRET_2 armor. */
  setHasSecondaryTurret: (enabled: boolean) => void;
  /** Set secondary turret type (no-op when secondary turret is off). */
  setSecondaryTurretType: (type: TurretType) => void;

  // Armor
  setArmorType: (type: ArmorTypeEnum) => void;
  setArmorTonnage: (tonnage: number) => void;
  setLocationArmor: (
    location: VehicleLocation | VTOLLocation | SuperHeavyVehicleLocation,
    points: number,
  ) => void;
  autoAllocateArmor: () => void;
  clearAllArmor: () => void;

  // Construction fields
  setStructureType: (structureType: VehicleStructureType) => void;
  setPassengerSlots: (passengerSlots: number) => void;
  /** Whole seats from 0 to `maxExtraCrewSeats`; other counts are clamped. */
  setExtraCrewSeats: (seats: number) => void;
  setTransporters: (transporters: readonly string[] | undefined) => void;
  setBaseChassisFireConWeight: (weight: number | undefined) => void;
  setFuelTonnage: (fuelTonnage: number | undefined) => void;
  setBarRating: (barRating: number | null) => void;
  setBarMaterialRating: (barMaterialRating: number | undefined) => void;
  /**
   * Recompute powerAmpWeight from current equipment list and engine type.
   * Caller may pass resolved catalog items to determine energy weapon weights;
   * if omitted, powerAmpWeight is reset to 0.
   */
  derivePowerAmpWeight: (
    resolvedItems?: import('@/types/equipment').IEquipmentItem[],
  ) => void;

  // Special Features
  setEnvironmentalSealing: (value: boolean) => void;
  setFlotationHull: (value: boolean) => void;
  setAmphibious: (value: boolean) => void;
  setTrailerHitch: (value: boolean) => void;
  setIsTrailer: (value: boolean) => void;

  // Equipment
  setEquipmentRearMounted: (instanceId: string, isRearMounted: boolean) => void;

  // Metadata
  markModified: (modified?: boolean) => void;
}

/**
 * Combined vehicle store type
 */
export type VehicleStore = VehicleState & VehicleActions;

// =============================================================================
// Factory Helpers
// =============================================================================

/**
 * Options for creating a new vehicle
 */
export interface CreateVehicleOptions extends IVehicleAllowanceSourceContext {
  hasNoControlSystems?: boolean;
  id?: string;
  name: string;
  tonnage: number;
  techBase: TechBase;
  motionType?: GroundMotionType;
  cruiseMP?: number;
  unitType?: UnitType.VEHICLE | UnitType.VTOL | UnitType.SUPPORT_VEHICLE;
}

/**
 * Generate a unique vehicle ID
 */
export function generateVehicleId(): string {
  return generateUUID();
}

/**
 * Create default vehicle state
 */
export function createDefaultVehicleState(
  options: CreateVehicleOptions,
): VehicleState {
  const id = options.id ?? generateVehicleId();
  const now = Date.now();
  const unitType = options.unitType ?? UnitType.VEHICLE;
  const motionType =
    unitType === UnitType.VTOL
      ? GroundMotionType.VTOL
      : (options.motionType ?? GroundMotionType.TRACKED);

  // Derive propulsion from the effective motion type, including VTOL defaults.
  const cruiseMP = options.cruiseMP ?? 4;
  const engineRating = computeStoredVehicleEngineRating(
    options.tonnage,
    cruiseMP,
    motionType,
    unitType === UnitType.SUPPORT_VEHICLE,
  );

  // Parse name into chassis and model
  const nameParts = options.name.split(' ');
  const defaultChassis = nameParts[0] || 'New Vehicle';
  const defaultModel = nameParts.slice(1).join(' ') || '';

  // Determine if VTOL
  const isVTOL = motionType === GroundMotionType.VTOL;

  return {
    // Identity
    id,
    name: options.name,
    chassis: defaultChassis,
    model: defaultModel,
    mulId: '-1',
    year: 3145,
    rulesLevel: RulesLevel.STANDARD,
    tonnage: options.tonnage,
    techBase: options.techBase,

    // Unit Type & Configuration
    unitType:
      unitType === UnitType.SUPPORT_VEHICLE
        ? unitType
        : isVTOL
          ? UnitType.VTOL
          : unitType,
    motionType,
    isOmni: options.isOmni ?? false,
    baseChassisTurretWeight: options.baseChassisTurretWeight,
    baseChassisSecondaryTurretWeight: options.baseChassisSecondaryTurretWeight,
    baseChassisSponsonPintleWeight: options.baseChassisSponsonPintleWeight,
    ...(unitType === UnitType.SUPPORT_VEHICLE &&
    options.baseChassisFireConWeight !== undefined
      ? { baseChassisFireConWeight: options.baseChassisFireConWeight }
      : {}),
    hasNoControlSystems: options.hasNoControlSystems ?? false,

    // Engine & Movement
    engineType: EngineType.STANDARD,
    engineRating,
    cruiseMP,
    flankMP: computeFlankMP(cruiseMP),

    // Turret
    turret: null,
    secondaryTurret: null,

    // Armor
    armorType: ArmorTypeEnum.STANDARD,
    armorTonnage: 0,
    armorAllocation: isVTOL
      ? createEmptyVTOLArmorAllocation()
      : createEmptyVehicleArmorAllocation(),

    // Special Features
    isSuperheavy: getVehicleArmorProfile({
      tonnage: options.tonnage,
      motionType,
      unitType,
    }).isSuperheavy,
    hasEnvironmentalSealing: false,
    hasFlotationHull: false,
    isAmphibious: false,
    hasTrailerHitch: false,
    isTrailer: false,

    // Construction Fields
    structureType: VehicleStructureType.STANDARD,
    crewSize: 0,
    passengerSlots: 0,
    extraCrewSeats: 0,
    barRating: unitType === UnitType.SUPPORT_VEHICLE ? 7 : null,
    powerAmpWeight: 0,

    // Equipment
    equipment: [],

    // Metadata
    isModified: true,
    createdAt: now,
    lastModifiedAt: now,
  };
}
