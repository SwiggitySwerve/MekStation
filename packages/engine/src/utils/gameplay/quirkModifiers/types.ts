/**
 * Shared types for quirk modifiers.
 */

/** The range Variable Range Targeting is set to. */
export type VariableRangeMode = 'long' | 'short';

/**
 * Quirk category for catalog organization.
 */
export type QuirkCategory =
  | 'targeting'
  | 'defensive'
  | 'piloting'
  | 'physical'
  | 'initiative'
  | 'combat'
  | 'crit'
  | 'heat'
  | 'campaign'
  | 'weapon';

/**
 * Combat pipeline a quirk affects.
 */
export type QuirkPipeline =
  | 'to-hit'
  | 'psr'
  | 'ejection'
  | 'movement'
  | 'initiative'
  | 'physical'
  | 'damage'
  | 'heat'
  | 'crit'
  | 'campaign';

/**
 * Quirk catalog entry.
 */
export interface IQuirkCatalogEntry {
  readonly id: string;
  readonly name: string;
  readonly category: QuirkCategory;
  readonly pipelines: readonly QuirkPipeline[];
  readonly combatEffect: string;
  /** Whether this is a positive (+) or negative (-) quirk */
  readonly isPositive: boolean;
}
