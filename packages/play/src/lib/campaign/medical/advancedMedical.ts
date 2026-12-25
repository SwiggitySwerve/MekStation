/**
 * Advanced Medical, as MekHQ runs it (`InjuryUtil.java` at
 * e7adc2c6f3b17ec8ad243d30843e22207fe935e4). A doctor treats each injury
 * once, on percentile dice, which can lengthen or shorten it. Every injury
 * then heals a day at a time, all of them at once (`healing.ts`). Without a
 * doctor an untreated injury may stall.
 *
 * @module campaign/medical/advancedMedical
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';

import {
  type IMedicalCheckResult,
  MedicalSystem,
} from '@/lib/campaign/medical/medicalTypes';
import {
  medicalLevel,
  SUPPORT_SKILL_LEVEL,
} from '@/lib/campaign/personnel/supportSkills';
import { hasSPA } from '@/lib/spa';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import type { RandomFn } from './standardMedical';

/** Percentile limits by Surgery level 0 to 10 (`InjuryUtil.java:78`, `:79`). */
const FUMBLE_LIMITS = [50, 40, 30, 20, 12, 6, 5, 4, 3, 2, 1];
const CRIT_LIMITS = [98, 97, 94, 89, 84, 79, 74, 69, 64, 59, 49];

/** A whole number from 0 to 99. */
const percentile = (random: RandomFn) => Math.floor(random() * 100);

/**
 * The percent of its time an injury takes this person: less for Pain
 * Resistance or else Iron Man (`Person.java:9078`). MekHQ also takes off for a
 * Toughness score, which people here do not have.
 */
export function abilityTimePercent(abilities: readonly string[]): number {
  return hasSPA(abilities, 'pain_resistance')
    ? 85
    : hasSPA(abilities, 'iron_man')
      ? 90
      : 100;
}

/**
 * The days a new injury takes: 80 to 120 percent of its type's time, scaled
 * for the person, at least 1 (`InjuryUtil.java:420`).
 */
export function healingDays(
  baseDays: number,
  abilities: readonly string[],
  random: RandomFn,
): number {
  const spread = 80 + Math.floor(random() * 41);
  return Math.max(
    1,
    Math.round((baseDays * spread * abilityTimePercent(abilities)) / 10_000),
  );
}

/**
 * The doctor's Surgery level. A doctor saved before staff had levels needs 7
 * on two dice, which is what a Veteran needs.
 */
function surgeryLevel(doctor: ICampaignRosterEntry): number {
  return SUPPORT_SKILL_LEVEL[
    medicalLevel(doctor) ?? MarketExperienceLevel.VETERAN
  ];
}

/** This doctor's percent chances to make a mistake and to shorten healing. */
export function advancedOdds(doctor: ICampaignRosterEntry): {
  readonly mistake: number;
  readonly quicker: number;
} {
  const level = surgeryLevel(doctor);
  return {
    mistake: FUMBLE_LIMITS[level] ?? 0,
    quicker: 99 - (CRIT_LIMITS[level] ?? 99),
  };
}

/**
 * One percentile roll on one injury. `healingDaysReduced` is what comes off
 * its healing time, negative when it gets longer.
 *
 * With a doctor (`InjuryUtil.java:438`): under the fumble limit the time
 * grows by a fifth, at least 5 days; over the critical limit a tenth comes
 * off, rounded up; otherwise the injury is treated and keeps its time.
 * Without one (`:658`): 30 in 100 the injury gains a day.
 */
export function advancedMedicalCheck(
  patient: ICampaignRosterEntry,
  injury: IInjury,
  doctor: ICampaignRosterEntry | null,
  random: RandomFn,
): IMedicalCheckResult {
  const roll = percentile(random);
  const days = injury.daysToHeal;
  const result = (
    outcome: IMedicalCheckResult['outcome'],
    targetNumber: number,
    healingDaysReduced: number,
  ): IMedicalCheckResult => ({
    patientId: patient.pilotId,
    ...(doctor ? { doctorId: doctor.pilotId } : {}),
    system: MedicalSystem.ADVANCED,
    roll,
    targetNumber,
    margin: roll - targetNumber,
    outcome,
    injuryId: injury.id,
    healingDaysReduced,
    modifiers: [],
  });

  if (!doctor)
    return roll < 30 ? result('worsened', 30, -1) : result('no_change', 30, 0);

  const level = surgeryLevel(doctor);
  const fumble = FUMBLE_LIMITS[level] ?? 0;
  const critical = CRIT_LIMITS[level] ?? 99;
  if (roll < fumble) {
    const longer = Math.max(Math.ceil(days * 1.2), days + 5);
    return result('fumble', fumble, days - longer);
  }
  const saved = days - Math.floor(days * 0.9);
  if (roll > critical && saved > 0)
    return result('critical_success', critical, saved);
  return result('treated', fumble, 0);
}
