/**
 * Injury value type for campaign personnel.
 *
 * @module campaign/Person
 */

// =============================================================================
// Injury Interface
// =============================================================================

/**
 * Represents a physical injury sustained by a person.
 *
 * Injuries track healing progress, permanence, and location/type.
 * Used for advanced medical tracking in campaign mode.
 *
 * @example
 * const injury: IInjury = {
 *   id: 'inj-001',
 *   type: 'Broken Arm',
 *   location: 'Left Arm',
 *   severity: 2,
 *   daysToHeal: 14,
 *   permanent: false,
 *   acquired: new Date('2025-01-15'),
 *   description: 'Fractured radius from mech ejection'
 * };
 */
export interface IInjury {
  /** Unique identifier for this injury */
  readonly id: string;

  /** Type of injury (e.g., 'Broken Bone', 'Burn', 'Concussion') */
  readonly type: string;

  /** Body location of the injury (e.g., 'Left Arm', 'Torso', 'Head') */
  readonly location: string;

  /** Severity level (1-5, higher = more severe) */
  readonly severity: number;

  /** Days remaining until healed (0 = healed) */
  readonly daysToHeal: number;

  /**
   * The days it needed when it happened, under Advanced and Alternate Medical.
   * Fighting can put an injury back to this, and a delay under Alternate is
   * never longer. Absent on Standard and older injuries.
   */
  readonly originalDays?: number;

  /** Whether this injury is permanent (cannot heal naturally) */
  readonly permanent: boolean;

  /** Date when the injury was acquired */
  readonly acquired: Date;

  /** Optional description of how the injury occurred */
  readonly description?: string;

  /** Optional modifier to skill checks while injured */
  readonly skillModifier?: number;

  /** Optional modifier to attribute checks while injured */
  readonly attributeModifier?: number;

  /** A doctor has worked on this injury, so rest cannot leave it permanent. */
  readonly treated?: boolean;

  /** Surgery on this permanent injury waits for the next day. */
  readonly surgeryOrdered?: boolean;

  /** Surgery fitted an implant that makes up for this permanent injury. */
  readonly hasProsthetic?: boolean;
}
