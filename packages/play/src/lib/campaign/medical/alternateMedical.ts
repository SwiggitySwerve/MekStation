/**
 * Alternate Advanced Medical, as MekHQ runs it. Every day an injury's time
 * drops by one and someone rolls two dice for it: the doctor on Surgery, or,
 * with no doctor and only on Mondays, the patient on Body. A failed roll gives
 * the day back. The roll on the last day decides how it ends.
 *
 * Line numbers are at MekHQ e7adc2c6f, in `AdvancedMedicalAlternateHealing.java`
 * unless named. MekHQ's option for fewer permanent injuries is left out, and
 * so is what a doctor's Cybernetics skill does for implants: nobody has it.
 *
 * @module campaign/medical/alternateMedical
 */
import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  type IMedicalCheckResult,
  MedicalSystem,
} from '@/lib/campaign/medical/medicalTypes';
import { recoveryDaysOn } from '@/lib/campaign/personnel/statusRules';
import { medicineTarget } from '@/lib/campaign/personnel/supportSkills';
import { hasSPA } from '@/lib/spa';

import type { RandomFn } from './standardMedical';

import { isMonday } from '../dayPipeline';
import { fatigueAfterBattle, fatigueOptions } from '../fatigue/fatigue';
import { roll2d6 } from '../utils/campaignDice';
import {
  alternateInjury,
  bodyInjuryModifier,
  COMPLICATION_DAYS,
  injurySeverity,
  primaryLocation,
} from './alternateInjuries';
import { type DoctorAbilityId, hasDoctorAbility } from './doctorAbilities';
import { longestInjury } from './healing';

/** MekHQ's score for someone with no Body of their own (`Attributes.java:94`). */
export const DEFAULT_BODY = 5;
/** What a check on one attribute needs (`AttributeCheckUtility.java`). */
const ATTRIBUTE_TARGET = 12;
/** `:9`, Interstellar Operations page 70. */
const PROSTHETIC_PENALTY = 4;
/** `megamek.common.units.Crew.DEATH`: this much injury kills. */
const DEADLY_SEVERITY = 6;

/**
 * What age does to Body, in hundredths, from each age on, when the campaign
 * uses aging (`AgingMilestone.java`, the running sum of its body column).
 */
const AGE_BODY: readonly (readonly [age: number, hundredths: number])[] = [
  [101, -750],
  [91, -550],
  [81, -375],
  [71, -225],
  [61, -100],
  [51, 0],
  [31, 100],
  [25, 50],
];

/**
 * The Body someone rolls on: their score, plus age and injuries, from 1 to 10
 * (`Attributes.java`, `getAdjustedAttributeScore`).
 */
export function bodyScore(
  entry: ICampaignRosterEntry,
  { useAgingEffects }: Pick<ICampaignOptions, 'useAgingEffects'>,
): number {
  const age = useAgingEffects ? (entry.agedTo ?? 0) : 0;
  const aged = AGE_BODY.find(([from]) => age >= from)?.[1] ?? 0;
  const score =
    (entry.body ?? DEFAULT_BODY) +
    Math.round(aged / 100) +
    bodyInjuryModifier(entry.injuries ?? []);
  return Math.min(10, Math.max(1, score));
}

/**
 * One roll for one injury. A doctor needs their Surgery number; without one the
 * patient needs 12 less Body, 3 less again (`:33-35`; MekHQ adds the -3 to the
 * number to roll). Every injury beyond the person's Toughness score makes it
 * harder (`:324`), an implant in the same limb by 4, and a doctor's abilities
 * take 1 off either (`getMiscPenalty`). The Toughness ability, which is not
 * the score, makes it 1 easier, and so does Fit (`getSPAModifiers`, `:182`);
 * a Hypochondriac is 1 harder to heal (`:319`). Both are the patient's, from
 * `abilities`, the ids on their pilot record. `margin` is the roll less
 * the number needed, within 10 (`ActionCheck.java`, `resolve`).
 */
export function alternateMedicalCheck(
  patient: ICampaignRosterEntry,
  injury: IInjury,
  doctor: ICampaignRosterEntry | null,
  doctorPilot: IPilot | null,
  options: ICampaignOptions,
  random: RandomFn,
  toughness = 0,
  abilities: readonly string[] = [],
): IMedicalCheckResult {
  const modifiers: { name: string; value: number }[] = doctor
    ? [{ name: 'Surgery Skill', value: medicineTarget(doctor, doctorPilot) }]
    : [
        { name: 'Attribute Check', value: ATTRIBUTE_TARGET },
        { name: 'Body', value: -bodyScore(patient, options) },
        { name: 'Unassisted Healing', value: -3 },
      ];
  if (patient.traits?.toughness)
    modifiers.push({ name: 'Toughness', value: -1 });
  if (hasSPA(abilities, 'atow_fit')) modifiers.push({ name: 'Fit', value: -1 });
  if (hasSPA(abilities, 'unofficial_hypochondriac'))
    modifiers.push({ name: 'Hypochondriac', value: 1 });
  // Someone nobody treats is their own healer.
  const healer = doctor ?? patient;
  const eased = (id: DoctorAbilityId) => (hasDoctorAbility(healer, id) ? 1 : 0);
  const severity =
    Math.max(0, injurySeverity(patient) - toughness) - eased('trauma_surgeon');
  if (severity > 0) modifiers.push({ name: 'Injuries', value: severity });
  const limb = primaryLocation(injury.location);
  if (
    patient.injuries?.some(
      (one) => one.hasProsthetic && primaryLocation(one.location) === limb,
    )
  )
    modifiers.push({
      name: 'Prosthetic',
      value: PROSTHETIC_PENALTY - eased('prosthesis_technician'),
    });

  const targetNumber = modifiers.reduce((sum, { value }) => sum + value, 0);
  const roll = roll2d6(random);
  const margin = Math.min(10, Math.max(-10, roll - targetNumber));
  return {
    patientId: patient.pilotId,
    ...(doctor ? { doctorId: doctor.pilotId } : {}),
    system: MedicalSystem.ALTERNATE,
    roll,
    targetNumber,
    margin,
    outcome: margin >= 0 ? 'healed' : margin >= -2 ? 'no_change' : 'worsened',
    injuryId: injury.id,
    healingDaysReduced: margin >= 0 ? injury.daysToHeal : 0,
    modifiers,
  };
}

export type HealingEffect =
  | 'recovery'
  | 'recoveryWithFatigue'
  | 'delayed'
  | 'permanent'
  | 'permanentWithComplication';

/** How an injury ends on this margin (`HealingMarginOfSuccessEffects.java`). */
export function healingEffect(margin: number): HealingEffect {
  if (margin >= 3) return 'recovery';
  if (margin >= 0) return 'recoveryWithFatigue';
  if (margin >= -2) return 'delayed';
  return margin >= -5 ? 'permanent' : 'permanentWithComplication';
}

export interface IAlternateDay {
  readonly options: ICampaignOptions;
  readonly date: Date;
  readonly doctorPilot: IPilot | null;
  /** The ids on the patient's pilot record. */
  readonly abilities: readonly string[];
  /** The patient's Toughness score; absent means 0. */
  readonly toughness?: number;
  /** Uses a point of the healer's Edge; false when none is left. */
  readonly spendEdge?: () => boolean;
  readonly random: RandomFn;
}

export interface IAlternateDayResult {
  readonly injuries: IInjury[];
  readonly recoveryTime: number;
  readonly wounds: number;
  readonly healed: IInjury[];
  readonly lasting: IInjury[];
  /** Treatments the doctor finished. */
  readonly jobs: number;
  readonly complications: number;
  readonly died: boolean;
  /** Set only when a narrow or failed roll tired the patient. */
  readonly fatigue?: number;
}

/**
 * One day for one patient (`:216-270`, `:451-503`). Returns their injuries,
 * recovery time and wounds, what healed or turned permanent, the doctor's
 * finished jobs, and fatigue or death where a bad or narrow roll caused it.
 */
export function alternateDay(
  patient: ICampaignRosterEntry,
  doctor: ICampaignRosterEntry | null,
  {
    options,
    date,
    doctorPilot,
    abilities,
    toughness,
    spendEdge,
    random,
  }: IAlternateDay,
): IAlternateDayResult {
  const before = patient.injuries ?? [];
  let injuries = [...before];
  const healed: IInjury[] = [];
  const lasting: IInjury[] = [];
  let tired = patient;
  let complications = 0;
  let died = false;
  const { useFatigue, fatigueRate } = fatigueOptions({ options });
  // Wounds from before injuries were recorded hurt too, and only need rest.
  const unrecorded = Math.max(0, patient.wounds - before.length);
  const isRecorded = before.some((one) => !one.permanent) && unrecorded === 0;

  const holistic = hasDoctorAbility(doctor ?? patient, 'holistic_care');
  // Unassisted healing only moves on Mondays (`:223-228`).
  for (const injury of doctor || isMonday(date) ? before : []) {
    if (injury.permanent) continue;
    const state = {
      ...patient,
      wounds: injuries.length + unrecorded,
      injuries,
    };
    const check = () =>
      alternateMedicalCheck(
        state,
        injury,
        doctor,
        doctorPilot,
        options,
        random,
        toughness,
        abilities,
      ).margin;
    // One day in 20 counts twice with Expert Holistic Care (`:326`).
    const twice = holistic && Math.floor(random() * 20) === 0;
    const left = injury.daysToHeal - (twice ? 2 : 1);
    let margin = check();
    // Edge only averts what would be permanent, on the last day (`:337-345`).
    if (left <= 0 && margin < -2 && spendEdge?.()) margin = check();
    const at = injuries.findIndex(({ id }) => id === injury.id);
    if (left > 0) {
      injuries[at] = { ...injury, daysToHeal: margin < 0 ? left + 1 : left };
      continue;
    }
    const effect = healingEffect(margin);
    if (effect === 'recovery' || effect === 'recoveryWithFatigue') {
      injuries.splice(at, 1);
      healed.push(injury);
    } else if (effect === 'delayed') {
      // An injury with no recorded first time, from Standard, is not capped.
      const longest = injury.originalDays ?? 6;
      const delay = Math.floor(random() * 6) + 1;
      injuries[at] = { ...injury, daysToHeal: Math.min(delay, longest) };
    } else {
      const permanent = { ...injury, permanent: true, daysToHeal: 0 };
      injuries[at] = permanent;
      lasting.push(permanent);
    }
    // A d6 of fatigue for everything but a clean recovery (`:485-489`).
    if (effect !== 'recovery' && useFatigue) {
      const points = (Math.floor(random() * 6) + 1) * fatigueRate;
      // The same gain as a battle's, with no wounds: scaled by their traits.
      tired = {
        ...tired,
        fatigue: fatigueAfterBattle(tired, points, 0, false, abilities),
      };
    }
    if (effect === 'permanentWithComplication') {
      injuries = [
        ...injuries,
        alternateInjury('Medical Complication', 'Body', COMPLICATION_DAYS, 1, {
          id: `${injury.id}:complication`,
          date,
          abilities,
          toughness,
          random,
        }),
      ];
      complications += 1;
      if (
        injurySeverity({ wounds: injuries.length + unrecorded, injuries }) >=
        DEADLY_SEVERITY
      ) {
        died = true;
        break;
      }
    }
  }

  const rest = isRecorded
    ? 0
    : Math.max(0, patient.recoveryTime - recoveryDaysOn(options, date));
  return {
    injuries,
    recoveryTime: Math.max(longestInjury(injuries), rest),
    wounds: Math.max(0, patient.wounds - healed.length - lasting.length),
    healed,
    lasting,
    // MekHQ also counts a task for a patient who healed alone (`:418-420`),
    // which it only pays out with other work, so it is not counted here.
    jobs: doctor ? healed.length : 0,
    complications,
    died,
    ...(tired === patient ? {} : { fatigue: tired.fatigue }),
  };
}
