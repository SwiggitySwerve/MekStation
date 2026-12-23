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

  /** Days since last vocational training check (used for monthly vocational XP rolls) */
  readonly vocationalXPTimer?: number;
}
