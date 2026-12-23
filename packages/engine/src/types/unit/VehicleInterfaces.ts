/**
 * Vehicle Unit Interfaces
 *
 * Defines interfaces for combat vehicles, VTOLs, and support vehicles.
 *
 * @see openspec/changes/add-multi-unit-type-support/tasks.md Phase 1.1
 */

import type { IUnitMountedEquipmentIdentity } from './MountedEquipmentInterfaces';
import type { VehicleSourceIdentity } from './VehicleSerialization';

import {
  SuperHeavyVehicleLocation,
  VehicleLocation,
  VTOLLocation,
} from '../construction/UnitLocation';
import { IGroundUnit, GroundMotionType } from './BaseUnitInterfaces';
import { UnitType } from './BattleMechInterfaces';

// ============================================================================
// Turret Configuration
// ============================================================================

/**
 * Turret type enumeration
 */
export enum TurretType {
  NONE = 'None',
  SINGLE = 'Single',
  DUAL = 'Dual',
  CHIN = 'Chin',
  SPONSON_LEFT = 'Sponson Left',
  SPONSON_RIGHT = 'Sponson Right',
}

/**
 * Turret configuration. A turret has no capacity of its own: only the
 * vehicle's total weight limits it (pinned MegaMek TestTank).
 */
export interface ITurretConfiguration {
  /** Type of turret */
  readonly type: TurretType;
  /** Turret rotation arc (degrees, 0 for fixed) */
  readonly rotationArc: number;
}

/** Source mechanism allowances are independent of installed turret layout. */
export interface IVehicleTurretSourceContext {
  readonly isOmni?: boolean;
  readonly baseChassisTurretWeight?: number;
  readonly baseChassisSecondaryTurretWeight?: number;
  readonly baseChassisSponsonPintleWeight?: number;
}

/**
 * Vehicle base-chassis allowances, including support-vehicle
 * `baseChassisFireConWeight` (BLKSupportTankFile.java:186-188,
 * BLKSupportVTOLFile.java:193-195, BLKLargeSupportTankFile.java:192-194 at
 * MegaMek 48fcb2f64a1b; BLKTankFile and BLKVTOLFile never load it).
 */
export interface IVehicleAllowanceSourceContext extends IVehicleTurretSourceContext {
  readonly baseChassisFireConWeight?: number;
}

// ============================================================================
// Vehicle Equipment
// ============================================================================

/**
 * Vehicle-mounted equipment item
 */
export interface IVehicleMountedEquipment extends IUnitMountedEquipmentIdentity {
  /** Preserve source BV identity only while this resolved mount is unchanged. */
  readonly sourceIdentity?: Readonly<VehicleSourceIdentity>;
  /** Explicit kind survives canonical IDs shared by ammunition and launchers. */
  readonly isAmmo?: boolean;
  /** Location where mounted */
  readonly location: VehicleLocation | VTOLLocation | SuperHeavyVehicleLocation;
  /** Is this rear-facing */
  readonly isRearMounted: boolean;
  /** Is this turret-mounted */
  readonly isTurretMounted: boolean;
  /** Is this sponson-mounted */
  readonly isSponsonMounted: boolean;
  readonly isChinTurretMounted?: boolean;
  readonly isPintleTurretMounted?: boolean;
  readonly isOmniPodMounted?: boolean;
  /** Source identity retained when no catalog definition is available. */
  readonly resolutionWarning?: {
    readonly code: 'unresolved-equipment';
    readonly sourceId: string;
    readonly attemptedId: string;
  };
  /** Linked ammunition ID */
  readonly linkedAmmoId?: string;
}

// ============================================================================
// Combat Vehicle Interface
// ============================================================================

/**
 * Interface for combat vehicles (tanks, APCs, etc.)
 */
export interface IVehicleIntroductionSourceContext {
  /** Native source build year may satisfy equipment introduction dates. */
  readonly originalBuildYear?: number;
  /** Loaded BLK engine construction flag, independent of chassis tech base. */
  readonly clanEngine?: boolean;
  /** BLK `armor_tech_level` (TechConstants level), when the source states it. */
  readonly armorTechLevel?: number;
}
/** Parsed armor facts that must survive a unit copy or a JSON round trip. */
export interface IVehicleArmorSource {
  readonly armorSourceError?: string;
  /** Installed combat vehicle patchwork materials keyed by native location. */
  readonly armorTypeByLocation?: Readonly<Record<string, number>>;
}

export interface IVehicle
  extends
    IGroundUnit,
    IVehicleArmorSource,
    IVehicleTurretSourceContext,
    IVehicleIntroductionSourceContext {
  /** Installed non-placeholder layout locations from the source. */
  readonly structureLocations?: readonly string[];
  readonly unitType: UnitType.VEHICLE;

  /** Motion type (Tracked, Wheeled, Hover, etc.) */
  readonly motionType: GroundMotionType;

  /** Turret configuration */
  readonly turret?: ITurretConfiguration;

  /** Secondary turret (for dual-turret vehicles) */
  readonly secondaryTurret?: ITurretConfiguration;

  /** Internal structure type code */
  readonly internalStructureType: number;

  /**
   * Armor per location. SuperHeavy tanks also carry the four extra sides
   * (Front Right, Front Left, Rear Right, Rear Left); Left and Right are 0.
   */
  readonly armorByLocation: Record<VehicleLocation, number> &
    Partial<Record<SuperHeavyVehicleLocation, number>>;

  /** Equipment mounted on this vehicle */
  readonly equipment: readonly IVehicleMountedEquipment[];

  // ===== Vehicle-Specific Options =====

  /** Is this a superheavy vehicle (>100 tons) */
  readonly isSuperheavy: boolean;

  /** Has environmental sealing */
  readonly hasEnvironmentalSealing: boolean;

  /** Has flotation hull */
  readonly hasFlotationHull: boolean;

  /** Has amphibious chassis */
  readonly isAmphibious: boolean;

  /** Has limited amphibious chassis */
  readonly limitedAmphibious?: boolean;

  /** Has trailer hitch */
  readonly hasTrailerHitch: boolean;

  /** Is this a trailer (no engine) */
  readonly isTrailer: boolean;

  /** Source-declared absence of control systems (BLKTankFile.java:268-270) */
  readonly hasNoControlSystems?: boolean;

  /** BLK `transporters` lines (troop space, bays); item slots use them. */
  readonly transporters?: readonly string[];

  /**
   * Last-computed BV 2.0 breakdown for this combat vehicle.
   *
   * Populated by the vehicle BV path (see {@link calculateVehicleBV}) and
   * persisted on the unit so status bars, force-level tools, and the parity
   * harness can read the breakdown without recomputing. Optional because
   * legacy fixtures and freshly-parsed units may not yet have a breakdown
   * attached.
   *
   * @spec openspec/changes/add-vehicle-battle-value/specs/vehicle-unit-system/spec.md
   *       — Requirement: Vehicle BV Breakdown on Unit State
   */
  readonly bvBreakdown?: import('@/utils/construction/vehicle/vehicleBV').IVehicleBVBreakdown;
}

// ============================================================================
// VTOL Interface
// ============================================================================

/**
 * Interface for VTOL (Vertical Take-Off and Landing) vehicles
 */
export interface IVTOL
  extends
    IGroundUnit,
    IVehicleArmorSource,
    IVehicleTurretSourceContext,
    IVehicleIntroductionSourceContext {
  readonly structureLocations?: readonly string[];
  readonly internalStructureType?: number;
  readonly unitType: UnitType.VTOL;

  /** Always VTOL motion type */
  readonly motionType: GroundMotionType.VTOL;

  /** Chin turret configuration */
  readonly chinTurret?: ITurretConfiguration;

  /** BLK `transporters` lines (troop space, bays); item slots use them. */
  readonly transporters?: readonly string[];

  /** Rotor type */
  readonly rotorType: string;

  /** Rotor hits remaining (max 2) */
  readonly rotorHits: number;

  /** Armor per location (includes rotor) */
  readonly armorByLocation: Record<VTOLLocation, number>;

  /** Equipment mounted on this VTOL */
  readonly equipment: readonly IVehicleMountedEquipment[];

  /**
   * Last-computed BV 2.0 breakdown for this VTOL.
   *
   * @spec openspec/changes/add-vehicle-battle-value/specs/vehicle-unit-system/spec.md
   *       — Requirement: Vehicle BV Breakdown on Unit State
   */
  readonly bvBreakdown?: import('@/utils/construction/vehicle/vehicleBV').IVehicleBVBreakdown;
}

// ============================================================================
// Support Vehicle Interface
// ============================================================================

/**
 * Support vehicle size class
 */
export enum SupportVehicleSizeClass {
  SMALL = 'Small',
  MEDIUM = 'Medium',
  LARGE = 'Large',
}

/**
 * Interface for support vehicles (civilian/non-combat vehicles)
 */
export interface ISupportVehicle
  extends IGroundUnit, IVehicleIntroductionSourceContext, IVehicleArmorSource {
  readonly isOmni?: boolean;
  readonly structureLocations?: readonly string[];
  readonly internalStructureType?: number;
  /** Omni chassis: fixed fire-control mass from the source (MiscType.java:707-711). */
  readonly baseChassisFireConWeight?: number;
  /** Fixed pintle (small) or sponson weight from the source; absent is MegaMek's unassigned. */
  readonly baseChassisSponsonPintleWeight?: number;
  readonly unitType: UnitType.SUPPORT_VEHICLE;

  /** Installed primary turret, including dual and support-VTOL chin types. */
  readonly turret?: ITurretConfiguration;

  /** Motion type */
  readonly motionType: GroundMotionType;

  /** Size class */
  readonly sizeClass: SupportVehicleSizeClass;

  /** Native BAR array value. Zero means the uniform source omitted its rating. */
  readonly barRating: number;

  /** Structural tech rating */
  readonly structuralTechRating: number;

  /** Armor tech rating */
  readonly armorTechRating: number;

  /** Engine tech rating */
  readonly engineTechRating: number;

  readonly transporters?: readonly string[];

  /** Source fuel in tons; BLKSupportTankFile.java:96-97. */
  readonly fuelTonnage?: number;

  /** Cargo capacity (tons) */
  readonly cargoCapacity: number;

  /**
   * Required crew from the one owner (Compute.getFullCrewSize); null while a
   * mount it depends on is unresolved.
   */
  readonly crewSize: number | null;

  /** Passenger capacity */
  readonly passengerCapacity: number;

  /**
   * Armor per location in MegaMek's layout for the chassis: six sides for a
   * LargeSupportTank, Turret 2 for a dual-turret SupportTank, Rotor for a
   * SupportVTOL.
   */
  readonly armorByLocation: Record<VehicleLocation, number> &
    Partial<Record<SuperHeavyVehicleLocation | VTOLLocation, number>>;

  /**
   * Per-location patchwork armor facts when `armorType === 7` (Patchwork).
   * Populated from BLK `<Location>_armor_type` / `<Location>_barrating` tags.
   */
  readonly patchworkArmors?: readonly import('@/utils/construction/vehicle/supportPatchworkArmor').SupportPatchworkLocationArmor[];

  /** Fail-closed diagnostic when a patchwork support BLK is incomplete or invalid. */
  readonly patchworkArmorError?: string;

  /** Equipment mounted on this vehicle */
  readonly equipment: readonly IVehicleMountedEquipment[];

  /**
   * Last-computed BV 2.0 breakdown for this support vehicle.
   *
   * @spec openspec/changes/add-vehicle-battle-value/specs/vehicle-unit-system/spec.md
   *       — Requirement: Vehicle BV Breakdown on Unit State
   */
  readonly bvBreakdown?: import('@/utils/construction/vehicle/vehicleBV').IVehicleBVBreakdown;
}

// ============================================================================
// Vehicle Unit Discriminated Union
// ============================================================================

/**
 * Canonical vehicle unit shape across all three vehicle subtypes.
 *
 * The BV dispatcher (`calculateBattleValueForUnit`) and per-unit consumers
 * (status bars, force-level tools, the parity harness) accept any of the
 * three vehicle interfaces, so we publish them under a single discriminated
 * union and narrow on `unitType`.
 *
 * Each member carries an optional `bvBreakdown` populated by the vehicle BV
 * calculator. The optionality matches BattleArmor / ProtoMech / Infantry —
 * legacy fixtures may not have a breakdown attached until the calculator
 * runs against them.
 *
 * @spec openspec/changes/add-vehicle-battle-value/specs/vehicle-unit-system/spec.md
 *       — Requirement: Vehicle BV Breakdown on Unit State
 * @spec openspec/changes/add-vehicle-battle-value/specs/battle-value-system/spec.md
 *       — Requirement: Vehicle BV Dispatch
 */
export type IVehicleUnit = IVehicle | IVTOL | ISupportVehicle;

// ============================================================================
// Type Guards
// ============================================================================

/**
 * Check if unit is a combat vehicle
 */
export function isVehicle(unit: { unitType: UnitType }): unit is IVehicle {
  return unit.unitType === UnitType.VEHICLE;
}

/**
 * Check if unit is a VTOL
 */
export function isVTOL(unit: { unitType: UnitType }): unit is IVTOL {
  return unit.unitType === UnitType.VTOL;
}

/**
 * Check if unit is a support vehicle
 */
export function isSupportVehicle(unit: {
  unitType: UnitType;
}): unit is ISupportVehicle {
  return unit.unitType === UnitType.SUPPORT_VEHICLE;
}

/**
 * Narrowing type guard for the {@link IVehicleUnit} discriminated union.
 *
 * Returns `true` when the candidate carries a vehicle-class `unitType`
 * (`VEHICLE`, `VTOL`, or `SUPPORT_VEHICLE`). Callers that hold a generic
 * `{ unitType }` reference can use this to narrow into the union before
 * routing to the vehicle BV calculator.
 */
export function isVehicleUnitShape(unit: {
  unitType: UnitType;
}): unit is IVehicleUnit {
  return (
    unit.unitType === UnitType.VEHICLE ||
    unit.unitType === UnitType.VTOL ||
    unit.unitType === UnitType.SUPPORT_VEHICLE
  );
}
