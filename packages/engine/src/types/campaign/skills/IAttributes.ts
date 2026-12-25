/**
 * Core attributes for a character in the MekStation campaign system.
 *
 * Attributes represent the fundamental capabilities of a character, ranging from 1-10
 * (except Edge which ranges from 0-10).
 */
export interface IAttributes {
  /** Strength (STR): Physical power and muscle. Range: 1-10 */
  readonly STR: number;

  /** Body (BOD): Overall fitness and physical endurance. Range: 1-10 */
  readonly BOD: number;

  /** Reflexes (REF): Reaction speed and agility. Range: 1-10 */
  readonly REF: number;

  /** Dexterity (DEX): Fine motor skills and hand-eye coordination. Range: 1-10 */
  readonly DEX: number;

  /** Intelligence (INT): Cognitive abilities and reasoning capacity. Range: 1-10 */
  readonly INT: number;

  /** Willpower (WIL): Mental determination and perseverance. Range: 1-10 */
  readonly WIL: number;

  /** Charisma (CHA): Social skills and personal magnetism. Range: 1-10 */
  readonly CHA: number;

  /** Edge (EDG): Luck and special abilities. Range: 0-10 */
  readonly Edge: number;
}
