import type { IEntity } from '@/types/core/IEntity';

import type { IAttributes } from './IAttributes';

/**
 * Metadata definition for a skill type in the MekStation campaign system.
 *
 * A skill type defines the core properties of a skill category, including its name,
 * description, difficulty, progression costs, and which attribute it's linked to.
 * Individual character skills reference a skill type to inherit these properties.
 *
 * Extends IEntity for universal identification (id + name).
 *
 * @example
 * const gunnerySkillType: ISkillType = {
 *   id: 'gunnery',
 *   name: 'Gunnery',
 *   description: 'Ability to aim and fire ballistic weapons',
 *   targetNumber: 4,
 *   costs: [0, 8, 8, 12, 16, 24, 32, 48, 64, 80, 120],
 *   linkedAttribute: 'DEX'
 * };
 */
export interface ISkillType extends IEntity {
  /**
   * Unique identifier for this skill type.
   *
   * Used to reference the skill type from skill instances and skill definitions.
   * Should be lowercase with hyphens (e.g., "gunnery", "piloting-mech", "first-aid").
   *
   * @example "gunnery"
   * @example "piloting-mech"
   */
  readonly id: string;

  /**
   * Display name of the skill type.
   *
   * Human-readable name shown in UI and character sheets.
   *
   * @example "Gunnery"
   * @example "Piloting (Mech)"
   */
  readonly name: string;

  /**
   * Description of what this skill represents and what it's used for.
   *
   * Explains the mechanical purpose and narrative context of the skill.
   *
   * @example "Ability to aim and fire ballistic weapons in combat"
   */
  readonly description: string;

  /**
   * Base target number for skill checks using this skill.
   *
   * The target number is the difficulty threshold for skill checks. A character
   * rolls 2d6 and adds their skill rating plus the linked attribute modifier.
   * If the total meets or exceeds the target number, the check succeeds.
   *
   * Typical range: 2-6 (lower is easier, higher is harder)
   *
   * @example 4 // Standard difficulty
   * @example 2 // Easy skill
   * @example 6 // Very difficult skill
   */
  readonly targetNumber: number;

  /**
   * XP cost progression for each skill level.
   *
   * costs[N] is the XP price of reaching level N from the level below, so
   * costs[0] is 0 and the last entry is the price of level 10.
   *
   * @example [0, 8, 8, 12, 16, 24, 32, 48, 64, 80, 120]
   */
  readonly costs: number[];

  /**
   * The attribute that modifies this skill.
   *
   * When making a skill check, the character adds the modifier of this attribute
   * to their skill rating. This creates a mechanical link between attributes and
   * skills, making certain attributes more valuable for certain skills.
   *
   * Must be a valid key from the IAttributes interface (STR, BOD, REF, DEX, INT, WIL, CHA, or Edge).
   *
   * @example "DEX" // Gunnery is modified by Dexterity
   * @example "INT" // Hacking is modified by Intelligence
   * @example "CHA" // Negotiation is modified by Charisma
   */
  readonly linkedAttribute: keyof IAttributes;
}
