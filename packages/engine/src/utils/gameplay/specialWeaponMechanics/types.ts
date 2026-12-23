/**
 * Special Weapon Mechanics Types
 *
 * Shared type definitions for weapon equipment flags, fire modes, and target status.
 */

import { CombatLocation } from '@/types/gameplay';
import { IWeaponAttack, IDiceRoll } from '@/types/gameplay';

// =============================================================================
// Fire Modes
// =============================================================================

/** Weapon fire mode selection */
export type WeaponFireMode =
  | 'standard' // Normal single-shot
  | 'ultra' // UAC: 2 shots
  | 'rotary' // RAC: 1-6 shots
  | 'lbx-slug' // LB-X: standard AC behavior
  | 'lbx-cluster'; // LB-X: cluster/shotgun behavior

// =============================================================================
// Special Weapon Result Types
// =============================================================================

/** Result of an LBX cluster attack */
export interface ILBXClusterResult {
  /** Weapon that fired */
  readonly weapon: IWeaponAttack;
  /** Cluster table roll */
  readonly clusterRoll: IDiceRoll;
  /** Number of cluster hits (1-damage pellets) */
  readonly hitsScored: number;
  /** Hit distribution across locations */
  readonly hitDistribution: readonly {
    location: CombatLocation;
    roll: IDiceRoll;
    damage: number;
  }[];
  /** Total damage */
  readonly totalDamage: number;
}

/** Result of AMS intercept */
export interface IAMSResult {
  /** Number of missile hits reduced */
  readonly hitsReduced: number;
  /** Number of missile hits remaining after AMS applies */
  readonly hitsRemaining: number;
  /** AMS ammo consumed */
  readonly ammoConsumed: number;
  /** Roll used for the cluster-table lookup */
  readonly roll: IDiceRoll;
  /** Original cluster roll before AMS */
  readonly clusterRoll: number;
  /** AMS cluster-table modifier */
  readonly clusterModifier: number;
  /** Cluster roll after AMS, clamped to table bounds */
  readonly modifiedClusterRoll: number;
}

/** Cluster roll modifiers from equipment */
export interface IClusterModifiers {
  /** Artemis IV / prototype IV / V bonus (+2/+1/+3) */
  readonly artemisBonus: number;
  /** Narc beacon bonus (+2) */
  readonly narcBonus: number;
  /** Low Profile target penalty (-4) */
  readonly lowProfilePenalty: number;
  /** Sandblaster SPA bonus (+4/+3/+2 by range on designated weapons) */
  readonly sandblasterBonus: number;
  /** Cluster Hitter SPA bonus (+1) */
  readonly clusterHitterBonus: number;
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
