/**
 * Standard Medical System - Basic healing mechanics
 *
 * Implements the standard medical system with simple skill checks:
 * - Doctor performs Medicine skill check
 * - Success (roll >= TN): heals injury completely
 * - Failure (roll < TN): no change, wait for next check
 * - No doctor: natural healing (very slow)
 *
 * @module campaign/medical/standardMedical
 */

import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  type IMedicalCheckResult,
  MedicalSystem,
} from '@/lib/campaign/medical/medicalTypes';
import { medicineTarget } from '@/lib/campaign/personnel/supportSkills';

import { roll2d6 } from '../utils/campaignDice';

/**
 * Random function type for injectable randomness (0-1)
 */
export type RandomFn = () => number;

/**
 * Natural healing without a doctor.
 * Much slower than with medical care.
 *
 * NPC behavior: NPCs heal too (medical domain = PROCESS). Entry is the sole
 * source of truth for identity; no vault pilot is needed for natural healing.
 *
 * @param patientEntry - The injured person's roster entry
 * @param injury - The injury being treated
 * @returns Medical check result (always no_change)
 */
export function naturalHealing(
  patientEntry: ICampaignRosterEntry,
  injury: IInjury,
): IMedicalCheckResult {
  const modifiers = [{ name: 'Natural Healing', value: 0 }];

  return {
    patientId: patientEntry.pilotId,
    system: MedicalSystem.STANDARD,
    roll: 0,
    targetNumber: 0,
    margin: 0,
    outcome: 'no_change',
    injuryId: injury.id,
    healingDaysReduced: 0,
    modifiers,
  };
}

/**
 * Standard medical check with doctor.
 *
 * Doctor performs Medicine skill check:
 * - Target Number = Medicine Skill + Modifiers
 * - Roll 2d6
 * - Success (roll >= TN): heals injury (daysToHeal → 0)
 * - Failure (roll < TN): no change, wait for next check
 * - A failure is rolled again for a point of the doctor's Edge, unless 12
 *   would not do either (`ActionCheck.java:303-324`)
 *
 * Modifiers:
 * - Tougher Healing: +1 per injury beyond 2 (if enabled)
 *
 * NPC behavior: NPCs heal too (medical domain = PROCESS). Pass
 * `doctorEntry = null` when no doctor is available (natural healing path).
 * NPC patients resolve injuries from `patientEntry.injuries ?? []`.
 * NPC doctors from `doctorEntry.pilotId` when `doctorPilot` is null.
 */
export function standardMedicalCheck(
  patientEntry: ICampaignRosterEntry,
  injury: IInjury,
  doctorEntry: ICampaignRosterEntry | null,
  doctorPilot: IPilot | null,
  options: ICampaignOptions,
  random: RandomFn,
  spendEdge?: () => boolean,
): IMedicalCheckResult {
  // No doctor: use natural healing
  if (!doctorEntry) {
    return naturalHealing(patientEntry, injury);
  }

  const medicineSkill = medicineTarget(doctorEntry, doctorPilot);

  const modifiers: { name: string; value: number }[] = [
    { name: 'Medicine Skill', value: medicineSkill },
  ];

  // Tougher healing: +1 per injury beyond 2, unless switched off. Saves from
  // before the option have no value and keep it.
  const patientInjuries = patientEntry.injuries ?? [];
  const tougherHealingModifier =
    options.tougherHealing === false
      ? 0
      : Math.max(0, patientInjuries.length - 2);
  if (tougherHealingModifier > 0) {
    modifiers.push({ name: 'Tougher Healing', value: tougherHealingModifier });
  }

  const targetNumber = modifiers.reduce((sum, m) => sum + m.value, 0);

  let roll = roll2d6(random);
  if (roll < targetNumber && targetNumber <= 12 && spendEdge?.())
    roll = roll2d6(random);

  const margin = roll - targetNumber;

  const outcome = margin >= 0 ? 'healed' : 'no_change';
  const healingDaysReduced = margin >= 0 ? injury.daysToHeal : 0;

  return {
    patientId: patientEntry.pilotId,
    doctorId: doctorEntry.pilotId,
    system: MedicalSystem.STANDARD,
    roll,
    targetNumber,
    margin,
    outcome: outcome as 'healed' | 'no_change',
    injuryId: injury.id,
    healingDaysReduced,
    modifiers,
  };
}
