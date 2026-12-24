/**
 * Vehicle Combat Interfaces
 *
 * State, results, and event payloads for the vehicle combat pipeline
 * (damage resolution, motive-damage rolls, vehicle critical hits).
 */

import type { EngineType } from '@/types/construction/EngineType';
import type {
  SuperHeavyVehicleLocation,
  VehicleLocation,
  VTOLLocation,
} from '@/types/construction/UnitLocation';
import type { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import type { TurretType } from '@/types/unit/VehicleInterfaces';

// =============================================================================
// Hit Location (Vehicle)
// =============================================================================

/**
 * The locations a vehicle hit location roll can resolve to.
 *
 * `turret_2` is the second of two turrets; only a VTOL has a `rotor`. Only a
 * vehicle with six armor sides has corners, and it has no left or right side.
 */
export type VehicleHitLocation =
  | 'front'
  | 'left_side'
  | 'right_side'
  | 'rear'
  | 'turret'
  | 'turret_2'
  | 'rotor'
  | 'front_right'
  | 'front_left'
  | 'rear_right'
  | 'rear_left';

/** The four places only a six-sided vehicle has. */
export type VehicleCornerLocation =
  | SuperHeavyVehicleLocation.FRONT_RIGHT
  | SuperHeavyVehicleLocation.FRONT_LEFT
  | SuperHeavyVehicleLocation.REAR_RIGHT
  | SuperHeavyVehicleLocation.REAR_LEFT;

/** A place a vehicle carries armor, structure and weapons. */
export type VehicleArmorLocation =
  | VehicleLocation
  | VTOLLocation
  | VehicleCornerLocation;

/**
 * Which arc the attacker hit from, relative to the target vehicle's facing.
 */
export type VehicleAttackDirection = 'front' | 'left' | 'right' | 'rear';

/** The side of a six-sided vehicle that faces an attacker. */
export type VehicleSixSide =
  | 'front'
  | 'front_right'
  | 'front_left'
  | 'rear_right'
  | 'rear_left'
  | 'rear';

/** SuperHeavyTank or LargeSupportTank: each has its own six-side table. */
export type VehicleSixSideClass = 'superheavy' | 'large_support';

/**
 * Outcome of a vehicle hit-location roll.
 */
export interface IVehicleHitLocationResult {
  readonly dice: readonly [number, number];
  readonly roll: number;
  readonly direction: VehicleAttackDirection | VehicleSixSide;
  readonly location: VehicleHitLocation;
  /** True when the table entry marks a TAC (Through-Armor Critical) trigger. */
  readonly isTAC: boolean;
  /**
   * Set when the roll also damages the motive system: what the struck side
   * adds to that roll.
   */
  readonly motiveModifier?: number;
  /** True when hull-down vehicle rules fixed the location without using the table roll. */
  readonly hullDownFixedLocation?: boolean;
  /** Short replay/debug reason for a hull-down fixed-location result. */
  readonly hullDownReason?: string;
}

// =============================================================================
// Motive Damage
// =============================================================================

/**
 * Severity of a motive-damage roll outcome.
 */
export type MotiveDamageSeverity =
  | 'none'
  | 'minor'
  | 'moderate'
  | 'heavy'
  | 'immobilized';

/**
 * What a hit did to the motive system: a roll on its table, or the cruise MP
 * a VTOL loses without a roll.
 */
export interface IMotiveDamageResult {
  readonly dice?: readonly [number, number];
  readonly roll?: number;
  readonly severity: MotiveDamageSeverity;
  /** How much cruise MP this roll deducts (positive number). */
  readonly mpPenalty: number;
  /** Whether this roll should also mark the vehicle as immobilized outright. */
  readonly immobilized: boolean;
}

export type IMotiveDamageRollResult = Required<IMotiveDamageResult>;

// =============================================================================
// Vehicle Critical Hit
// =============================================================================

/**
 * Kind of vehicle critical hit (per TW crit table).
 */
export type VehicleCritKind =
  | 'none'
  | 'crew_stunned'
  | 'crew_killed'
  | 'commander_hit'
  | 'copilot_hit'
  | 'pilot_hit'
  | 'weapon_destroyed'
  | 'weapon_jammed'
  | 'cargo_hit'
  | 'driver_hit'
  | 'fuel_tank'
  | 'engine_hit'
  | 'ammo_explosion'
  | 'stabilizer_hit'
  | 'sensor_hit'
  | 'turret_jammed'
  | 'turret_locked'
  | 'turret_destroyed'
  | 'rotor_damage'
  | 'rotor_destroyed'
  | 'flight_stabilizer';

/**
 * Result of a vehicle crit-table roll.
 */
export interface IVehicleCritRollResult {
  readonly dice: readonly [number, number];
  readonly roll: number;
  readonly kind: VehicleCritKind;
}

// =============================================================================
// Turret
// =============================================================================

/**
 * Which (if any) of the vehicle's turrets are locked.
 */
export interface ITurretLockState {
  readonly primaryLocked: boolean;
  readonly secondaryLocked: boolean;
  /** `true` while jammed, `false` once cleared, absent if never jammed. */
  readonly primaryJammed?: boolean;
  readonly secondaryJammed?: boolean;
}

// =============================================================================
// Vehicle Combat State
// =============================================================================

/**
 * Motive-damage counters tracked on the vehicle's combat state. These are
 * updated by the combat pipeline; the underlying unit remains immutable.
 */
export interface IMotiveDamageState {
  /** Cruise MP recorded when combat started (pre-penalty). */
  readonly originalCruiseMP: number;
  /** Accumulated cruise-MP reduction (always ≥ 0). */
  readonly penaltyMP: number;
  /** Degrees of motive damage suffered, each once. Absent while there are none. */
  readonly steeringDamage?: readonly MotiveDamageSeverity[];
  /** Set once the vehicle is fully immobilized. */
  readonly immobilized: boolean;
  /**
   * Set when a Hover/Naval/Hydrofoil vehicle is taking on water damage
   * and will be destroyed after sinking resolves.
   */
  readonly sinking: boolean;
  /** Primary turret has been locked by a crit. */
  readonly turretLocked: boolean;
  /** Engine-hit count; engine hits immobilize but do not destroy the vehicle. */
  readonly engineHits: number;
  /** Driver-hit count (per TW, 2 kills the crew). */
  readonly driverHits: number;
  /** Commander-hit count (per TW, 2 kills the crew). */
  readonly commanderHits: number;
  /**
   * Counts rounds despite the persisted name; decremented at Initiative.
   * MegaMek 48fcb2f64 Tank.java:1112-1121 (Tank.newRound).
   */
  readonly crewStunnedPhases: number;
}

/**
 * Full combat state for a vehicle (armor, structure, motive counters, turret
 * lock, altitude). Kept separate from the unit itself so construction data
 * remains immutable.
 */
export interface IVehicleCombatState {
  readonly unitId: string;
  readonly motionType: GroundMotionType;
  /** Vehicle primary turret configuration used by vehicle-specific combat modifiers. */
  readonly turretType?: TurretType;
  /** Engine type used by vehicle critical-hit fuel-tank / engine-hit effects. */
  readonly engineType?: EngineType | string | number;
  /** Armor remaining per vehicle location. */
  readonly armor: Readonly<Partial<Record<VehicleArmorLocation, number>>>;
  /** Internal structure remaining per vehicle location. */
  readonly structure: Readonly<Partial<Record<VehicleArmorLocation, number>>>;
  /**
   * Locations built without armor. Absent when there are none. Armor a
   * campaign unit has already lost does not put a location here.
   */
  readonly unarmoredLocations?: readonly VehicleArmorLocation[];
  readonly destroyedLocations: readonly VehicleArmorLocation[];
  readonly motive: IMotiveDamageState;
  readonly turretLock: ITurretLockState;
  /**
   * Per `tier5-audit-cleanup` Phase C 3.A: True when the vehicle's primary
   * turret pivoted from its previous facing during the current turn. Used
   * by `calculateChinTurretPivotModifier` (toHit/vehicleModifiers.ts) to
   * apply the +1 chin-turret-pivot penalty. Callers SHALL set this true
   * when the turret rotates and SHALL clear it at end-of-turn alongside
   * other per-turn flags. Optional for backward-compat; absent/false on
   * legacy state objects means no penalty applies.
   */
  readonly turretPivotedThisTurn?: boolean;
  /** Altitude for VTOLs (0 = hover, 1-5 = flight). Undefined for ground vehicles. */
  readonly altitude?: number;
  readonly destroyed: boolean;
  readonly destructionCause?:
    | 'damage'
    | 'motive_immobilized'
    | 'engine_destroyed'
    | 'ammo_explosion'
    | 'fuel_tank_explosion'
    | 'crash'
    | 'sinking'
    | 'crew_killed'
    | 'turret_destroyed';
}

// =============================================================================
// Damage Results
// =============================================================================

/**
 * Per-location damage resolution outcome for a vehicle.
 */
export interface IVehicleLocationDamage {
  readonly location: VehicleArmorLocation;
  readonly damage: number;
  readonly armorDamage: number;
  readonly structureDamage: number;
  readonly armorRemaining: number;
  readonly structureRemaining: number;
  /** Damage counted this phase, when special armor changed it. */
  readonly phaseDamage?: number;
  readonly destroyed: boolean;
  /** Whether the damage broke into structure (triggers motive roll). */
  readonly structureExposed: boolean;
}

/**
 * Aggregate result of one vehicle damage-resolution call.
 */
export interface IVehicleResolveDamageResult {
  readonly state: IVehicleCombatState;
  readonly locationDamages: readonly IVehicleLocationDamage[];
  readonly motiveRoll?: IMotiveDamageResult;
  readonly unitDestroyed: boolean;
  readonly destructionCause?: IVehicleCombatState['destructionCause'];
}

// =============================================================================
// Effective MP
// =============================================================================

/**
 * Effective cruise / flank MP after motive-damage penalties.
 */
export interface IEffectiveVehicleMP {
  readonly cruiseMP: number;
  readonly flankMP: number;
  readonly immobilized: boolean;
}
