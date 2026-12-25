/**
 * SPA (Special Pilot Abilities) Type Definitions
 * Shared types and interfaces for SPA system.
 */

// =============================================================================
// Edge Trigger System Types
// =============================================================================

/**
 * MegaMek-style Edge trigger options. Edge is not a generic critical
 * canceller; each trigger has specific usage conditions.
 */
export type EdgeTriggerType =
  | 'edge_when_headhit'
  | 'edge_when_tac'
  | 'edge_when_ko'
  | 'edge_when_explosion'
  | 'edge_when_masc_fails'
  | 'edge_when_uac_jams_or_malfunctions'
  | 'edge_when_risc_fail'
  | 'edge_when_eject_fails'
  | 'edge_when_fire'
  | 'edge_when_breach'
  | 'edge_when_aero_alt_loss'
  | 'edge_when_aero_explosion'
  | 'edge_when_aero_ko'
  | 'edge_when_aero_lucky_crit'
  | 'edge_when_aero_nuke_crit'
  | 'edge_when_aero_unit_cargo_lost';

/**
 * State of a pilot's Edge points during a game.
 */
export interface IEdgeState {
  /** Maximum Edge points (set at game start, typically 1-3) */
  readonly maxPoints: number;
  /** Remaining Edge points */
  readonly remainingPoints: number;
  /** History of Edge uses this game */
  readonly usageHistory: readonly IEdgeUsage[];
}

/**
 * Record of a single Edge usage.
 */
interface IEdgeUsage {
  /** Which trigger was used */
  readonly trigger: EdgeTriggerType;
  /** Turn when Edge was used */
  readonly turn: number;
  /** Unit that used Edge */
  readonly unitId: string;
  /** Brief description of what was rerolled/negated */
  readonly description: string;
}
