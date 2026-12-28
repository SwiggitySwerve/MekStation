/**
 * @module campaign/medical/medicalTypes
 */

/**
 * Enumeration of available medical systems in the campaign.
 *
 * - STANDARD: Basic medical system with simple healing mechanics
 * - ADVANCED: Advanced medical system with detailed medical checks
 */
export enum MedicalSystem {
  STANDARD = 'standard',
  ADVANCED = 'advanced',
  ALTERNATE = 'alternate',
}

export interface IMedicalCheckResult {
  readonly patientId: string;

  readonly doctorId?: string;

  readonly system: MedicalSystem;

  /** The dice roll result */
  readonly roll: number;

  readonly targetNumber: number;

  /** Margin of success/failure (positive = success, negative = failure) */
  readonly margin: number;

  /**
   * Outcome of the medical check. `treated` is Advanced Medical's ordinary
   * treatment: the injury keeps its healing time.
   */
  readonly outcome:
    | 'healed'
    | 'treated'
    | 'no_change'
    | 'worsened'
    | 'permanent_healed'
    | 'critical_success'
    | 'fumble';

  readonly injuryId: string;

  readonly healingDaysReduced: number;

  readonly modifiers: readonly { name: string; value: number }[];
}

export interface ISurgeryResult extends IMedicalCheckResult {
  /** Whether a permanent injury was removed by surgery */
  readonly permanentRemoved: boolean;

  readonly prostheticInstalled: boolean;
}
