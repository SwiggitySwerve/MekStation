import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  type IMedicalCheckResult,
  MedicalSystem,
} from '@/lib/campaign/medical/medicalTypes';

import { advancedMedicalCheck } from './advancedMedical';
import { alternateMedicalCheck } from './alternateMedical';
import { standardMedicalCheck, type RandomFn } from './standardMedical';

export interface IMedicalCheckContext {
  readonly system: MedicalSystem;
  readonly patientEntry: ICampaignRosterEntry;
  readonly injury: IInjury;
  readonly doctorEntry: ICampaignRosterEntry | null;
  readonly doctorPilot: IPilot | null;
  readonly options: ICampaignOptions;
  readonly random: RandomFn;
  /** Uses a point of the doctor's Edge; false when none is left. */
  readonly spendEdge?: () => boolean;
}

/**
 * Dispatch a medical check to the appropriate system implementation.
 *
 * NPC behavior: NPCs heal too (medical domain = PROCESS). Pass
 * `doctorEntry = null` when no doctor is available. NPC patients and doctors
 * resolve identity from their respective `entry.pilotId`; vault pilots are
 * null for NPC entries.
 */
export function performMedicalCheck({
  system,
  patientEntry,
  injury,
  doctorEntry,
  doctorPilot,
  options,
  random,
  spendEdge,
}: IMedicalCheckContext): IMedicalCheckResult {
  switch (system) {
    case MedicalSystem.STANDARD:
      return standardMedicalCheck(
        patientEntry,
        injury,
        doctorEntry,
        doctorPilot,
        options,
        random,
        spendEdge,
      );
    case MedicalSystem.ADVANCED:
      return advancedMedicalCheck(
        patientEntry,
        injury,
        doctorEntry,
        random,
        spendEdge,
      );
    case MedicalSystem.ALTERNATE:
      return alternateMedicalCheck(
        patientEntry,
        injury,
        doctorEntry,
        doctorPilot,
        options,
        random,
      );
    default:
      const _exhaustive: never = system;
      return _exhaustive;
  }
}
