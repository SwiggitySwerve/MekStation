/**
 * Indirect Fire Interfaces
 *
 * Type definitions for the indirect-fire combat pipeline: spotter election,
 * NARC/iNarc beacon overrides, semi-guided TAG, forward-observer SPA, and
 * the four event payload variants emitted during resolution.
 *
 * Extracted from CombatInterfaces.ts (PR-types-split — G9) to pre-empt the
 * 1000+ LOC threshold before Wave 9 aero-combat additions land.
 */

import type { IHexCoordinate } from './HexGridInterfaces';

// =============================================================================
// Indirect Fire System
// =============================================================================

/**
 * Discriminator for how an indirect-fire resolution was established.
 *
 * - `'los'`            — a friendly LOS spotter was elected
 * - `'narc'`           — target NARC-marked by attacker's team (no LOS spotter needed)
 * - `'inarc'`          — target iNarc-marked by attacker's team
 * - `'semi-guided-tag'`— semi-guided LRM with current-turn TAG on target
 */
export type IndirectFireBasis = 'los' | 'narc' | 'inarc' | 'semi-guided-tag';

/**
 * Fire mode toggle for per-weapon combat state.
 * Indirect-eligible weapons (LRM family, MML-LRM mode, Mek Mortar) may be
 * toggled to 'Indirect'. A flamer may be set to 'Heat', and a laser with a
 * RISC laser pulse module to 'Pulse'. An LB-X autocannon fires a slug as
 * 'Direct' or a cluster round, and an Ultra or Rotary one a burst of that many
 * shots. A multi-missile launcher with both kinds of rounds fires short-range
 * ones as 'Direct' or long-range ones as 'LRM'. An iNarc launcher fires a
 * homing pod as 'Direct', or one of the other pods by its name; all others
 * SHALL remain 'Direct'.
 */
export const WEAPON_FIRE_MODES = [
  'Direct',
  'Indirect',
  'LRM',
  'Heat',
  'Pulse',
  'Cluster',
  'Burst2',
  'Burst3',
  'Burst4',
  'Burst5',
  'Burst6',
  'Haywire',
  'Explosive',
  'Nemesis',
  'ECM',
] as const;

export type WeaponFireMode = (typeof WEAPON_FIRE_MODES)[number];

/**
 * Result returned by `InteractiveSession.computeIndirectFireContext`.
 *
 * Consumed by the to-hit pipeline before each attack roll resolves.
 * When `permitted` is false, the attack MUST be rejected; the `reason`
 * string is surfaced to the UI / event log.
 */
export interface IIndirectFireResolution {
  /** Whether indirect fire is permitted for this attack. */
  readonly permitted: boolean;
  /** Whether this resolves as an actual indirect attack (attacker has no LOS). */
  readonly isIndirect: boolean;
  /**
   * Elected spotter unit ID. `null` when basis is 'narc'/'inarc'/'semi-guided-tag'
   * or when isIndirect is false.
   */
  readonly spotterId: string | null;
  /** How the indirect resolution was established. Present when isIndirect=true. */
  readonly basis?: IndirectFireBasis;
  /**
   * Integer to-hit penalty to add to the running to-hit number.
   * 0 for direct-fire or semi-guided-tag with active TAG.
   * 1 = base indirect only (stationary spotter or NARC/iNarc).
   * 2 = base + spotter walked.
   */
  readonly toHitPenalty: number;
  /**
   * True when a walking LOS spotter's Forward Observer SPA cancelled the
   * walked-spotter penalty. Consumers use this to emit the matching audit
   * event after the selected-spotter event.
   */
  readonly forwardObserverApplied?: boolean;
  /**
   * True when the attacker's Oblique Attacker SPA reduced the final
   * indirect-fire penalty. The net penalty remains in `toHitPenalty`.
   */
  readonly obliqueAttackerApplied?: boolean;
  /**
   * True when the elected LOS spotter's Comm Implant or Boosted Comm Implant
   * reduced the source-backed indirect LRM spotter target number by 1.
   */
  readonly commImplantApplied?: boolean;
  /**
   * Elected LOS spotter attacked this turn, adding +1 to the penalty
   * (MegaMek ComputeToHit.java L1540-1544 — audit C-5).
   */
  readonly spotterAttackedThisTurn?: boolean;
  /** Penalty points cancelled by Forward Observer, when represented. */
  readonly spotterMovementPenaltyCancelled?: number;
  /** Penalty points cancelled by Comm Implant / Boosted Comm Implant. */
  readonly commImplantPenaltyRelief?: number;
  /** Human-readable reason when permitted=false. */
  readonly reason?: string;
}

// =============================================================================
// Indirect Fire Event Variants
// =============================================================================

/**
 * Shared payload fields carried by every indirect-fire event.
 * All four event types embed these fields for consistent event-log
 * queries and columnar formatting.
 */
export interface IIndirectFireEventBase {
  /** The unit that declared the attack. */
  readonly attackerId: string;
  /** Elected spotter unit ID; null for NARC/iNarc/TAG resolutions. */
  readonly spotterId: string | null;
  /** Weapon slot ID used in the attack. */
  readonly weaponId: string;
  /** Ammo bin ID consumed by the attack; undefined for energy weapons. */
  readonly ammoId?: string;
  /** Target hex in `"q,r"` canonical form. */
  readonly targetHex: IHexCoordinate;
  /** Net to-hit penalty applied by the indirect resolution. */
  readonly toHitPenalty: number;
  /** How the resolution was established. */
  readonly basis: IndirectFireBasis;
  /**
   * Elected LOS spotter attacked this turn, adding +1 to the penalty
   * (MegaMek ComputeToHit.java L1540-1544 — audit C-5). The pre-fix
   * spotterGunnery/spotterSkillModifier payload fields are retired: the
   * (gunnery-4)/2 term was an artillery-only rule misapplied to LRMs.
   */
  readonly spotterAttackedThisTurn?: boolean;
}

/** What a reader calls a spotter the delivered event does not name. */
export const UNSEEN_SPOTTER_NAME = 'an unseen spotter';

/**
 * A spotter event as a viewer receives it. The stored event names the spotter;
 * in a fog-of-war match the copy sent to a viewer who does not know that unit
 * has no `spotterId`.
 */
export type IViewedSpotterPayload<TPayload extends IIndirectFireEventBase> =
  Omit<TPayload, 'spotterId'> & { readonly spotterId?: TPayload['spotterId'] };

/**
 * Emitted when a friendly LOS spotter is successfully elected for an
 * indirect-fire attack (basis='los').
 */
export interface IIndirectFireSpotterSelectedPayload extends IIndirectFireEventBase {
  /** Always 'los' for this event type. */
  readonly basis: 'los';
  /** Always non-null for LOS resolution. */
  readonly spotterId: string;
}

/**
 * Emitted when the elected spotter is destroyed between to-hit time and
 * damage resolution, forcing an auto-miss.
 */
export interface IIndirectFireSpotterLostPayload extends IIndirectFireEventBase {
  /** Human-readable destruction reason. */
  readonly reason: string;
}

/**
 * Emitted in addition to IndirectFireSpotterSelected when the spotter's
 * pilot has the FORWARD_OBSERVER SPA and the +1 spotter-walked penalty
 * is cancelled.
 */
export interface IIndirectFireForwardObserverPayload extends IIndirectFireEventBase {
  /** Number of penalty points cancelled by the FO ability (always 1). */
  readonly penaltyCancelled: number;
}

/**
 * Emitted when indirect fire is permitted via NARC or iNarc beacon
 * (no LOS spotter required; basis='narc'|'inarc').
 */
export interface IIndirectFireNarcOverridePayload extends IIndirectFireEventBase {
  /** 'narc' or 'inarc' for this event type. */
  readonly basis: 'narc' | 'inarc';
  /** Always null — no unit was elected as spotter. */
  readonly spotterId: null;
}
