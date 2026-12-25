/**
 * A day of care for everyone who is hurt. The day pipeline and the older
 * `advanceDay` both heal through `processHealing`.
 *
 * Standard: a patient's doctor works on one injury every day, or every so
 * many days with a healing waiting period. When the check fails, or no doctor
 * works on the patient that day, the day counts as rest. MekHQ heals one hit a
 * day the same way (`MedicalController.java` at
 * e7adc2c6f3b17ec8ad243d30843e22207fe935e4); its fifteen days a hit without a
 * doctor are seven here, the length this game has always used.
 *
 * Advanced: a doctor treats every untreated injury once, an injury with no
 * doctor may stall, and then all of them heal by the day
 * (`InjuryUtil.java:92`).
 *
 * Alternate: a roll on every injury every day with a doctor, on Mondays
 * without, and the last one decides how it ends
 * (`medical/alternateMedical.ts`).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IInjury } from '@/types/campaign/Person';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { MedicalSystem } from '@/lib/campaign/medical/medicalTypes';
import {
  canReturnToDuty,
  hasLeftoverWounds,
  isRosterPilotDeparted,
  isRosterPilotRecovering,
  recoveryDaysOn,
  recovered,
} from '@/lib/campaign/personnel/statusRules';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

import type { HealedPersonEvent } from './dayReportTypes';

import { alternateDay } from './medical/alternateMedical';
import { spendEdge } from './medical/doctorAbilities';
import { assignDoctors, surgeonFor } from './medical/doctorCapacity';
import { healInjuries } from './medical/healing';
import { performMedicalCheck } from './medical/performMedicalCheck';
import { performSurgery } from './medical/surgery';
import { toughnessScore } from './personnel/toughness';
import { finishJobs } from './progression/serviceExperience';

type EntryPatch = Partial<ICampaignRosterEntry>;

interface ICareDay {
  readonly campaign: ICampaign;
  readonly date: Date;
  readonly entries: readonly ICampaignRosterEntry[];
  readonly pilots: ReadonlyMap<string, IPilot>;
  readonly random: () => number;
  /** The most patients doctors can treat; absent means no limit. */
  readonly beds?: number;
}

/** One patient's part of the day. */
interface IPatientDay extends ICareDay {
  /** Uses a point of the healer's Edge; false when none is left. */
  readonly spendEdge: () => boolean;
}

/**
 * Whether the doctor examines this injury today: every `period` days, counted
 * from the day of the injury, so a saved campaign keeps its schedule. MekHQ
 * waits `HEAL_WAITING_PERIOD` days between two checks (`CampaignOption.java:418`,
 * `MedicalController.java:162` and `:248` at
 * e7adc2c6f3b17ec8ad243d30843e22207fe935e4).
 */
function isCheckDay(
  acquired: Date,
  date: Date,
  period: number | undefined,
): boolean {
  if (!period || period <= 1) return true;
  const dayOf = (at: Date) => Math.floor(new Date(at).getTime() / 86_400_000);
  const since = dayOf(date) - dayOf(acquired);
  return since > 0 && since % period === 0;
}

/**
 * Standard: the doctor checks the first healable injury. Success takes the
 * place of the day's rest and counts as a finished job.
 */
function checkOne(
  injuries: IInjury[],
  patient: ICampaignRosterEntry,
  doctor: ICampaignRosterEntry | null,
  { campaign: { options }, date, pilots, random, spendEdge }: IPatientDay,
) {
  const rest = { days: recoveryDaysOn(options, date), jobs: 0 };
  const next = injuries.findIndex((injury) => !injury.permanent);
  const open = injuries[next];
  if (
    !open ||
    !doctor ||
    !isCheckDay(open.acquired, date, options.healingWaitingPeriod)
  )
    return rest;
  const injury = { ...open, treated: true };
  injuries[next] = injury;
  const { healingDaysReduced } = performMedicalCheck({
    system: options.medicalSystem ?? MedicalSystem.STANDARD,
    patientEntry: patient,
    injury,
    doctorEntry: doctor,
    doctorPilot: pilots.get(doctor.pilotId) ?? null,
    options,
    random,
    spendEdge,
  });
  return healingDaysReduced === 0
    ? rest
    : { days: healingDaysReduced, jobs: healingDaysReduced > 0 ? 1 : 0 };
}

/**
 * Advanced: one roll for every injury no doctor has treated. A doctor treats
 * them when the waiting period allows, and each ordinary treatment counts as
 * a finished job; with no doctor the roll may add a day.
 */
function checkEach(
  injuries: IInjury[],
  patient: ICampaignRosterEntry,
  doctor: ICampaignRosterEntry | null,
  { campaign: { options }, date, pilots, random, spendEdge }: IPatientDay,
) {
  let jobs = 0;
  for (const [index, injury] of Array.from(injuries.entries())) {
    if (injury.permanent || injury.treated || injury.daysToHeal <= 0) continue;
    if (
      doctor &&
      !isCheckDay(injury.acquired, date, options.healingWaitingPeriod)
    )
      continue;
    const { outcome, healingDaysReduced } = performMedicalCheck({
      system: MedicalSystem.ADVANCED,
      patientEntry: patient,
      injury,
      doctorEntry: doctor,
      doctorPilot: doctor ? (pilots.get(doctor.pilotId) ?? null) : null,
      options,
      random,
      spendEdge,
    });
    injuries[index] = {
      ...injury,
      daysToHeal: injury.daysToHeal - healingDaysReduced,
      ...(doctor ? { treated: true } : {}),
    };
    if (outcome === 'treated') jobs += 1;
  }
  return { days: recoveryDaysOn(options, date), jobs };
}

/** One day's change to a patient: the doctor's work, then the healing. */
function careFor(
  patient: ICampaignRosterEntry,
  doctor: ICampaignRosterEntry | null,
  day: IPatientDay,
) {
  const {
    campaign: { options },
    date,
    pilots,
    random,
  } = day;
  if (options.medicalSystem === MedicalSystem.ALTERNATE)
    return alternateDay(patient, doctor, {
      options,
      date,
      random,
      spendEdge: day.spendEdge,
      toughness: toughnessScore(day.campaign, patient.pilotId),
      doctorPilot: doctor ? (pilots.get(doctor.pilotId) ?? null) : null,
      abilities:
        pilots
          .get(patient.pilotId)
          ?.abilities?.map(({ abilityId }) => abilityId) ?? [],
    });
  const injuries = [...(patient.injuries ?? [])];
  const advanced = options.medicalSystem === MedicalSystem.ADVANCED;
  const check = advanced ? checkEach : checkOne;
  const { days, jobs } = check(injuries, patient, doctor, day);
  const after = healInjuries({ ...patient, injuries }, days, advanced);
  // MekHQ: one in six, and only when no doctor ever worked on the injury
  // (`InjuryUtil.java:590`).
  const lasting = options.permanentInjuries
    ? after.healed
        .filter(({ treated }) => !treated && random() < 1 / 6)
        .map((injury) => ({ ...injury, permanent: true, daysToHeal: 0 }))
    : [];
  return {
    ...after,
    injuries: [...after.injuries, ...lasting],
    lasting,
    jobs,
    complications: 0,
    died: false,
  };
}

/** Carry out the surgery ordered for this person. */
function operate(
  patient: ICampaignRosterEntry,
  { campaign: { options }, entries, pilots, random }: ICareDay,
): { patch: EntryPatch; news: string[] } | null {
  const ordered = patient.injuries?.some((injury) => injury.surgeryOrdered);
  if (!ordered || isRosterPilotDeparted(patient)) return null;
  if (
    patient.status === CampaignPilotStatus.KIA ||
    patient.status === CampaignPilotStatus.MIA
  )
    return null;
  // The order waits while no doctor is fit to work.
  const surgeon = surgeonFor(patient, entries, pilots);
  if (!surgeon) return null;

  const news: string[] = [];
  const injuries = (patient.injuries ?? []).flatMap((injury) => {
    if (!injury.surgeryOrdered) return [injury];
    const { surgeryOrdered: _done, ...rest } = injury;
    const { permanentRemoved, prostheticInstalled } = performSurgery(
      patient,
      injury,
      surgeon,
      pilots.get(surgeon.pilotId) ?? null,
      options,
      random,
    );
    const what = `${surgeon.pilotName} operated on ${patient.pilotName} (${injury.type.toLowerCase()})`;
    if (permanentRemoved) {
      news.push(`${what}: the injury is gone.`);
      return [];
    }
    if (prostheticInstalled) {
      news.push(`${what}: an implant now makes up for the injury.`);
      return [{ ...rest, hasProsthetic: true }];
    }
    news.push(`${what}: the surgery did not help.`);
    return [rest];
  });
  return { patch: { injuries }, news };
}

export function processHealing(day: ICareDay): {
  readonly patches: Map<string, EntryPatch>;
  readonly events: HealedPersonEvent[];
  /** Surgery and injuries that will not heal, one sentence each. */
  readonly news: { readonly personId: string; readonly text: string }[];
} {
  const patches = new Map<string, EntryPatch>();
  const events: HealedPersonEvent[] = [];
  const news: { personId: string; text: string }[] = [];
  const doctors = assignDoctors(
    day.entries,
    day.pilots,
    day.campaign.options,
    day.beds,
  );

  /** Finished treatments, by doctor. */
  const jobs = new Map<string, number>();
  /** Edge used today, by the healer who used it. */
  const edge = new Map<string, EntryPatch>();

  for (const entry of day.entries) {
    const personId = entry.pilotId;
    const surgery = operate(entry, day);
    if (surgery) {
      patches.set(personId, surgery.patch);
      news.push(...surgery.news.map((text) => ({ personId, text })));
    }
    const patient = surgery ? { ...entry, ...surgery.patch } : entry;

    if (hasLeftoverWounds(patient)) {
      patches.set(personId, { ...surgery?.patch, ...recovered(patient) });
      continue;
    }
    if (!isRosterPilotRecovering(patient)) continue;

    const doctor = doctors.get(personId) ?? null;
    const healer = doctor ?? patient;
    const spendEdgeToday = () => {
      if (!day.campaign.options.useSupportEdge) return false;
      const { pilotId, pilotName } = healer;
      const spent = spendEdge({ ...healer, ...edge.get(pilotId) }, day.date);
      if (!spent) return false;
      edge.set(pilotId, spent);
      news.push({
        personId: pilotId,
        text: `${pilotName} used a point of Edge while treating ${doctor ? entry.pilotName : 'themselves'}.`,
      });
      return true;
    };
    const care = careFor(patient, doctor, {
      ...day,
      spendEdge: spendEdgeToday,
    });
    if (doctor && care.jobs)
      jobs.set(doctor.pilotId, (jobs.get(doctor.pilotId) ?? 0) + care.jobs);
    const returnedToActive =
      !care.died && canReturnToDuty(care.injuries, care.recoveryTime);
    patches.set(personId, {
      injuries: care.injuries,
      recoveryTime: care.recoveryTime,
      wounds: care.wounds,
      ...('fatigue' in care ? { fatigue: care.fatigue } : {}),
      ...(returnedToActive ? recovered(patient) : {}),
      ...(care.died ? { status: CampaignPilotStatus.KIA } : {}),
    });
    if (care.complications)
      news.push({
        personId,
        text: care.died
          ? `${entry.pilotName} died of medical complications.`
          : `${entry.pilotName} has a medical complication.`,
      });
    news.push(
      ...care.lasting.map(({ type }) => ({
        personId,
        text: `${entry.pilotName}'s ${type.toLowerCase()} healed badly and is permanent. A doctor can operate on it.`,
      })),
    );
    if (care.healed.length > 0 || returnedToActive)
      events.push({
        personId,
        personName: entry.pilotName,
        healedInjuries: care.healed.map(({ id }) => id),
        returnedToActive,
      });
  }
  for (const entry of day.entries) {
    const earned = {
      ...finishJobs(entry, jobs.get(entry.pilotId) ?? 0, day.campaign.options),
      ...edge.get(entry.pilotId),
    };
    if (Object.keys(earned).length > 0)
      patches.set(entry.pilotId, { ...patches.get(entry.pilotId), ...earned });
  }
  return { patches, events, news };
}
