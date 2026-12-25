/**
 * Special Weapon Mechanics Types
 *
 * Shared type definitions for weapon equipment flags and target status.
 */

/** Cluster roll modifiers from equipment */
export interface IClusterModifiers {
  /** Artemis IV / prototype IV / V bonus (+2/+1/+3) */
  readonly artemisBonus: number;
  /** Narc beacon bonus (+2) */
  readonly narcBonus: number;
  /** Low Profile target penalty (-4) */
  readonly lowProfilePenalty: number;
  /** The firing pilot's one cluster ability (`getPilotClusterModifier`). */
  readonly pilotBonus: number;
  /** MRM penalty (-1) */
  readonly mrmPenalty: number;
  /** ATM self-guidance (+2) */
  readonly atmBonus: number;
  /** Total modifier */
  readonly total: number;
}

/** Target status flags affecting weapon resolution */
export interface ITargetStatusFlags {
  /** Target has a NARC or iNARC Homing beacon attached */
  readonly narcedTarget?: boolean;
  /** Target is TAG-designated this turn */
  readonly tagDesignated?: boolean;
  /** Target has active ECM (nullifies target-anchored Narc/TAG guidance). */
  readonly ecmProtected?: boolean;
  /** Attacker-to-target flight path has active ECM (nullifies Artemis guidance). */
  readonly flightPathEcmAffected?: boolean;
  /** Attack is resolving as indirect fire; linked missile guidance bonuses do not apply. */
  readonly isIndirectFire?: boolean;
  /** Attacking unit has active stealth armor; MegaMek suppresses its Artemis guidance. */
  readonly attackerStealthActive?: boolean;
  /** Target has the Low Profile unit quirk. */
  readonly lowProfile?: boolean;
  /** Final attack roll of the hit; with `toHitNumber`, decides a Low Profile glancing blow. */
  readonly attackRoll?: number;
  /** Final to-hit target number of the hit. */
  readonly toHitNumber?: number;
}

/** Attacker weapon equipment flags */
export interface IWeaponEquipmentFlags {
  /** Weapon has Artemis IV FCS linked */
  readonly hasArtemisIV?: boolean;
  /** Weapon has prototype Artemis IV FCS linked */
  readonly hasPrototypeArtemisIV?: boolean;
  /** Weapon has Artemis V FCS linked */
  readonly hasArtemisV?: boolean;
  /** An Apollo system aims this MRM launcher. */
  readonly hasApollo?: boolean;
  /** Weapon is using semi-guided LRM ammo */
  readonly isSemiGuided?: boolean;
}
