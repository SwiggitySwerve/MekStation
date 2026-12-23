/**
 * Personnel Progression Types
 *
 * Defines types for XP awards, aging milestones, special abilities, and trait flags.
 * These types support the personnel progression system with 8 XP sources, aging effects,
 * and special ability acquisition.
 *
 * @module campaign/progression/progressionTypes
 */

// =============================================================================
// XP Source Type
// =============================================================================

/**
 * Union type for all XP award sources.
 *
 * - scenario: Participation in a scenario/battle
 * - kill: Enemy unit destroyed
 * - task: Completed task/objective
 * - vocational: Vocational training (monthly roll)
 * - admin: Administrative duties (periodic award)
 * - mission: Mission completion (success/failure/outstanding)
 * - education: Education/academy training (future)
 * - award: Special award or bonus
 */
export type XPSource =
  | 'scenario'
  | 'kill'
  | 'task'
  | 'vocational'
  | 'admin'
  | 'mission'
  | 'education'
  | 'award';

// =============================================================================
// XP Award Event
// =============================================================================

/**
 * Represents a single XP award event.
 *
 * Immutable record of XP awarded to a person from a specific source.
 * Used for tracking XP history and audit trails.
 *
 * @example
 * const event: IXPAwardEvent = {
 *   personId: 'person-001',
 *   source: 'scenario',
 *   amount: 1,
 *   description: 'Scenario participation - Raid on Hesperus II'
 * };
 */
export interface IXPAwardEvent {
  /** ID of the person receiving XP */
  readonly personId: string;

  /** Source of the XP award */
  readonly source: XPSource;

  /** Amount of XP awarded */
  readonly amount: number;

  /** Description of why XP was awarded */
  readonly description: string;
}

// =============================================================================
// Special Ability (SPA)
// =============================================================================

// =============================================================================
// Person Traits
// =============================================================================

/**
 * Trait flags for personnel.
 *
 * These are optional boolean flags that modify skill costs, aging effects,
 * and other progression mechanics. Traits can be acquired through:
 * - Character creation (origin-only traits)
 * - Old age (Slow Learner from 61, Glass Jaw from 71)
 * - SPA acquisition (veterancy roll, purchase)
 *
 * @example
 * const traits: IPersonTraits = {
 *   fastLearner: true,
 *   slowLearner: false,
 *   gremlins: false,
 *   techEmpathy: true,
 *   toughness: false,
 *   glassJaw: false,
 *   hasGainedVeterancySPA: false,
 *   vocationalXPTimer: 15
 * };
 */
export interface IPersonTraits {
  /** Fast Learner: -20% XP cost for skill improvement */
  readonly fastLearner?: boolean;

  /** Slow Learner: +20% XP cost for skill improvement */
  readonly slowLearner?: boolean;

  /** Gremlins: +10% XP cost for tech skills */
  readonly gremlins?: boolean;

  /** Tech Empathy: -10% XP cost for tech skills */
  readonly techEmpathy?: boolean;

  /** Toughness: Absorb additional damage (prevents Glass Jaw application at age 61+) */
  readonly toughness?: boolean;

  /** Glass Jaw: Reduced consciousness threshold (applied at age 61+ unless has Toughness) */
  readonly glassJaw?: boolean;

  /** Flag indicating person has already gained a veterancy SPA (prevents duplicate rolls) */
  readonly hasGainedVeterancySPA?: boolean;

  /** Days since last vocational training check (used for monthly vocational XP rolls) */
  readonly vocationalXPTimer?: number;
}

// =============================================================================
// Progression Delta Types
// =============================================================================

/**
 * Delta returned by XP award functions.
 *
 * - vault: increment pilot's lifetime XP tracking (null for NPCs)
 * - roster: increment entry.xp and entry.campaignXpEarned (null for NPCs)
 *
 * The caller (PR3) commits these deltas atomically.
 */
export interface IXpAwardDelta {
  readonly vault: null;
  readonly roster: {
    readonly pilotId: string;
    /** Amount to add to entry.xp */
    readonly xpDelta: number;
    /** Amount to add to entry.campaignXpEarned */
    readonly campaignXpDelta: number;
  } | null;
}

/**
 * Delta returned by SPA purchase.
 *
 * - vault: new ability ref to append to pilot.abilities (null for NPCs or failure)
 * - roster: XP delta to apply to entry (null for NPCs or failure)
 * - success: whether the purchase succeeded
 * - reason: failure reason if success is false
 */
export interface ISpaPurchaseDelta {
  readonly vault: {
    readonly pilotId: string;
    /** New ability reference to append to pilot.abilities */
    readonly newAbility: {
      readonly abilityId: string;
      readonly acquiredDate: string;
      readonly xpSpent: number;
    };
  } | null;
  readonly roster: {
    readonly pilotId: string;
    /** Amount to subtract from entry.xp (negative delta) */
    readonly xpDelta: number;
  } | null;
  readonly success: boolean;
  readonly reason?: string;
}
