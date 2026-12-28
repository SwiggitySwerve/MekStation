/**
 * Unit-Type-Specific Location Enumerations
 *
 * Defines equipment mounting locations for different unit types.
 * Used for equipment compatibility filtering and placement validation.
 */

/**
 * Vehicle locations
 * Combat vehicles have 6 primary locations
 */
export enum VehicleLocation {
  /** Front facing armor and equipment */
  FRONT = 'Front',
  /** Left side armor and equipment */
  LEFT = 'Left',
  /** Right side armor and equipment */
  RIGHT = 'Right',
  /** Rear facing armor and equipment */
  REAR = 'Rear',
  /** Primary turret (if equipped) - can rotate 360 degrees */
  TURRET = 'Turret',
  /** Secondary turret for dual-turret vehicles (independent rotation) */
  TURRET_2 = 'Turret 2',
  /** Body/chassis - internal components */
  BODY = 'Body',
}

/**
 * SuperHeavy tank and LargeSupportTank locations (six-side layout).
 * MegaMek: SuperHeavyTank.java:66-74, LargeSupportTank.java:65-72. A dual
 * turret pair is Turret (rear) and Turret 2 (front), as on ordinary tanks.
 */
export enum SuperHeavyVehicleLocation {
  FRONT = 'Front',
  FRONT_RIGHT = 'Front Right',
  FRONT_LEFT = 'Front Left',
  REAR_RIGHT = 'Rear Right',
  REAR_LEFT = 'Rear Left',
  REAR = 'Rear',
  TURRET = 'Turret',
  TURRET_2 = 'Turret 2',
  BODY = 'Body',
}

/**
 * VTOL locations
 * Extends vehicle locations with rotor
 */
export enum VTOLLocation {
  FRONT = 'Front',
  LEFT = 'Left',
  RIGHT = 'Right',
  REAR = 'Rear',
  /** Turret (chin turret typically) */
  TURRET = 'Turret',
  BODY = 'Body',
  /** Rotor assembly - critical for flight */
  ROTOR = 'Rotor',
}

/**
 * Aerospace fighter locations
 * Based on weapon arcs and structural areas
 */
export enum AerospaceLocation {
  /** Forward firing arc */
  NOSE = 'Nose',
  /** Left wing - includes left aft arc */
  LEFT_WING = 'Left Wing',
  /** Right wing - includes right aft arc */
  RIGHT_WING = 'Right Wing',
  /** Rear firing arc */
  AFT = 'Aft',
  /** Main body/fuselage - internal components */
  FUSELAGE = 'Fuselage',
}

/**
 * Small craft locations
 * Similar to aerospace but may have additional internal bays
 */
export enum SmallCraftLocation {
  NOSE = 'Nose',
  LEFT_SIDE = 'Left Side',
  RIGHT_SIDE = 'Right Side',
  AFT = 'Aft',
  /** Main hull - structural and cargo areas */
  HULL = 'Hull',
}

/**
 * JumpShip and WarShip locations
 * Capital ships with comprehensive arc coverage
 */
export enum CapitalShipLocation {
  /** Forward firing arc */
  NOSE = 'Nose',
  /** Forward left arc */
  FRONT_LEFT_SIDE = 'FL',
  /** Forward right arc */
  FRONT_RIGHT_SIDE = 'FR',
  /** Aft left arc */
  AFT_LEFT_SIDE = 'AL',
  /** Aft right arc */
  AFT_RIGHT_SIDE = 'AR',
  /** Rear firing arc */
  AFT = 'Aft',
  /** Broadside - both sides */
  LEFT_BROADSIDE = 'LBS',
  RIGHT_BROADSIDE = 'RBS',
}

/**
 * Battle Armor locations
 * Squad-based equipment mounting
 */
export enum BattleArmorLocation {
  /** Entire squad - shared equipment */
  SQUAD = 'Squad',
  /** Individual trooper body */
  BODY = 'Body',
  /** Left arm/manipulator */
  LEFT_ARM = 'Left Arm',
  /** Right arm/manipulator */
  RIGHT_ARM = 'Right Arm',
  /** Left leg — AP weapons only */
  LEFT_LEG = 'Left Leg',
  /** Right leg — AP weapons only */
  RIGHT_LEG = 'Right Leg',
  /** Turret mount (if equipped) */
  TURRET = 'Turret',
}

/**
 * ProtoMech locations
 * Simplified mech-like structure
 */
export enum ProtoMechLocation {
  HEAD = 'Head',
  TORSO = 'Torso',
  LEFT_ARM = 'Left Arm',
  RIGHT_ARM = 'Right Arm',
  LEGS = 'Legs',
  /** Main gun mount - special equipment slot */
  MAIN_GUN = 'Main Gun',
}
