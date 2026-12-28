/**
 * Infantry Unit Interfaces
 *
 * Canonical types for infantry platoon construction per TechManual rules.
 * Discriminated unions are used for motive type and specialization.
 */

// BLKInfantryFile.java:183-227,277-339 at MegaMek 48fcb2f64.
export const INFANTRY_ARMOR_FLAG_TAGS = [
  'encumberingarmor',
  'spacesuit',
  'dest',
  'sneakcamo',
  'sneakir',
  'sneakecm',
] as const;

export const PROSTHETIC_DAMAGE_SLOTS = [
  'prostheticEnhancement1',
  'prostheticEnhancement2',
] as const;

export const ALL_PROSTHETIC_SLOTS = [
  ...PROSTHETIC_DAMAGE_SLOTS,
  'extraneousPair1',
  'extraneousPair2',
] as const;

// Motive Type (infantry-specific, more granular than SquadMotionType)

/**
 * Infantry motive type per TW platoon rules.
 *
 * Foot and Jump are leg-powered. Motorized uses trucks/APCs shared by platoon.
 * Mechanized subtypes each correspond to a vehicle hull class.
 */
export enum InfantryMotive {
  FOOT = 'Foot',
  JUMP = 'Jump',
  MOTORIZED = 'Motorized',
  MECHANIZED_TRACKED = 'MechanizedTracked',
  MECHANIZED_WHEELED = 'MechanizedWheeled',
  MECHANIZED_HOVER = 'MechanizedHover',
  MECHANIZED_VTOL = 'MechanizedVTOL',
}

// Movement Points by Motive

/** Ground and jump MP pair for a platoon */
export interface IInfantryMP {
  /** Hexes moved on the ground per turn */
  readonly groundMP: number;
  /** Hexes moved via jump per turn (0 if no jump capability) */
  readonly jumpMP: number;
}

// Platoon Composition

/**
 * Platoon composition: squad count × troopers per squad.
 *
 * total troopers = squads × troopersPerSquad, capped at 30.
 */
export interface IPlatoonComposition {
  /** Number of squads (1–10) */
  readonly squads: number;
  /** Troopers per squad (1–10) */
  readonly troopersPerSquad: number;
}

// Weapon Table Entry

/**
 * A single entry from the infantry weapon table.
 * damage/divisor and range info are consumed by combat calculations.
 */
export interface IInfantryWeaponEntry {
  /** Stable editor option id (`inf-*`) */
  readonly id: string;
  /** Equipment catalog id of the infantry weapon this option is a view over */
  readonly catalogId: string;
  /** Human-readable display name */
  readonly name: string;
  /** Whether this is a heavy support weapon (Mechanized/Motorized only) */
  readonly isHeavy: boolean;
  /** Damage divisor applied to trooper count per TW rules */
  readonly damageDivisor: number;
  /**
   * Canonical damage per trooper for this weapon, as consumed by
   * MegaMek's `Infantry.getDamagePerTrooper()` formula
   * (`InfantryWeapon.getInfantryDamage()`). A non-negative number.
   *
   * This is the OUTGOING per-trooper damage figure — distinct from
   * `damageDivisor`, which governs INCOMING-damage division. The
   * infantry record sheet's damage row is computed from this value.
   */
  readonly infantryDamage: number;
  /** Short-range bracket (hexes) */
  readonly rangeShort: number;
  /** Medium-range bracket (hexes) */
  readonly rangeMedium: number;
  /** Long-range bracket (hexes) */
  readonly rangeLong: number;
  /** Heat generated per volley (for fusion weapons) */
  readonly heat: number;
  /** Ammo type identifier (empty string if no ammo required) */
  readonly ammoType: string;
  /** Special rule tags consumed by combat/record-sheet callers */
  readonly special: readonly string[];
  /** Secondary weapon ratio denominator (1 per N troopers) */
  readonly secondaryRatio: number;
}

// Field Gun

/**
 * Spec-name field gun shape.
 *
 * This is the construction-facing name. Runtime
 * store objects use `IInfantryFieldGun`, which extends this shape with the
 * legacy `equipmentId/name/crew` fields already consumed by the UI and BV
 * adapter.
 */
export interface IFieldGun {
  /** Weapon catalog ID matching the approved field-gun list */
  readonly weaponId: string;
  /** Ammo rounds allocated to this field gun */
  readonly ammoRounds: number;
  /** Number of troopers required to operate the gun */
  readonly crewCount: number;
}

/**
 * Field gun configuration: a mech-scale weapon crewed by platoon members.
 *
 * Crew members operating the gun do NOT fire personal weapons.
 * Field guns are not allowed for Jump or Mechanized motive platoons.
 */
export interface IInfantryFieldGun extends IFieldGun {
  /** Equipment ID matching the weapon catalog */
  readonly equipmentId: string;
  /** Display name */
  readonly name: string;
  /** Number of troopers required to operate the gun */
  readonly crew: number;
  /** Ammo rounds allocated to this field gun */
  readonly ammoRounds: number;
}

// Field Gun Catalog Entry

/**
 * An entry in the approved field-gun list.
 */
export interface IFieldGunCatalogEntry {
  /** Stable equipment ID */
  readonly id: string;
  /** The name a saved platoon and a unit file hold */
  readonly name: string;
  /** The name the editor shows, where the list offers the gun */
  readonly label?: string;
  /** Deployed weapon tonnage for transport/reference display */
  readonly tonnage: number;
  /** Minimum crew required */
  readonly crewRequired: number;
  /** Rounds in one full bin; 0 for a gun without ammunition */
  readonly defaultAmmoRounds: number;
  /** MegaMek's internal name of that bin (`AmmoType.java`, 48fcb2f64) */
  readonly ammoName?: string;
}

// Anti-Mech Training

/**
 * Motives that are eligible for anti-mech training.
 * Motorized is explicitly excluded per TW rules.
 */
export const ANTI_MECH_ELIGIBLE_MOTIVES = new Set<InfantryMotive>([
  InfantryMotive.FOOT,
  InfantryMotive.JUMP,
  InfantryMotive.MECHANIZED_TRACKED,
  InfantryMotive.MECHANIZED_WHEELED,
  InfantryMotive.MECHANIZED_HOVER,
  InfantryMotive.MECHANIZED_VTOL,
]);

// Sneak-suit eligible motives

/** Only Foot platoons may use sneak armor suits */
export const SNEAK_ELIGIBLE_MOTIVES = new Set<InfantryMotive>([
  InfantryMotive.FOOT,
]);

// Platoon Defaults per Motive

/**
 * Default platoon composition per TechManual tables for each motive type.
 */
export const PLATOON_DEFAULTS: Record<InfantryMotive, IPlatoonComposition> = {
  [InfantryMotive.FOOT]: { squads: 7, troopersPerSquad: 4 },
  [InfantryMotive.JUMP]: { squads: 5, troopersPerSquad: 5 },
  [InfantryMotive.MOTORIZED]: { squads: 7, troopersPerSquad: 4 },
  [InfantryMotive.MECHANIZED_TRACKED]: { squads: 4, troopersPerSquad: 5 },
  [InfantryMotive.MECHANIZED_WHEELED]: { squads: 4, troopersPerSquad: 5 },
  [InfantryMotive.MECHANIZED_HOVER]: { squads: 4, troopersPerSquad: 5 },
  [InfantryMotive.MECHANIZED_VTOL]: { squads: 2, troopersPerSquad: 5 },
};

/**
 * Movement points per motive type per TechManual.
 */
export const MOTIVE_MP: Record<InfantryMotive, IInfantryMP> = {
  [InfantryMotive.FOOT]: { groundMP: 1, jumpMP: 0 },
  [InfantryMotive.JUMP]: { groundMP: 1, jumpMP: 3 },
  [InfantryMotive.MOTORIZED]: { groundMP: 3, jumpMP: 0 },
  [InfantryMotive.MECHANIZED_TRACKED]: { groundMP: 3, jumpMP: 0 },
  [InfantryMotive.MECHANIZED_WHEELED]: { groundMP: 4, jumpMP: 0 },
  [InfantryMotive.MECHANIZED_HOVER]: { groundMP: 5, jumpMP: 0 },
  [InfantryMotive.MECHANIZED_VTOL]: { groundMP: 1, jumpMP: 5 },
};

/**
 * Maximum troopers for VTOL motive per TW rules.
 */
export const VTOL_MAX_TROOPERS = 10;

/** Platoon size bounds */
export const PLATOON_MIN_TROOPERS = 5;
export const PLATOON_MAX_TROOPERS = 30;
