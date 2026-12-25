/**
 * Who treats whom. A doctor works while fit for duty, never on themselves,
 * and on no more patients than they have beds for. The player's choice goes
 * first; everyone else gets the doctor with the fewest patients.
 */
import type { ICampaignOptions } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  isRosterPilotDeployable,
  isRosterPilotRecovering,
} from '@/lib/campaign/personnel/statusRules';
import {
  EXPERIENCE_RANK,
  isDoctor,
  medicalLevel,
  medicineTarget,
} from '@/lib/campaign/personnel/supportSkills';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

type Pilots = ReadonlyMap<string, IPilot>;

/**
 * How many patients a doctor can treat. With Doctors Use Administration each
 * experience level above or below Regular changes that by a fifth (MekHQ
 * `Person.java:7758` at e7adc2c6f3b17ec8ad243d30843e22207fe935e4).
 */
export function getDoctorCapacity(
  doctor: ICampaignRosterEntry,
  options: ICampaignOptions,
): number {
  const base = options.maxPatientsPerDoctor;
  const level = medicalLevel(doctor);
  if (!options.doctorsUseAdministration || !level) return base;
  const steps =
    EXPERIENCE_RANK[level] - EXPERIENCE_RANK[MarketExperienceLevel.REGULAR];
  return Math.round(base * (1 + 0.2 * steps));
}

/** The doctors who can work today. */
export function workingDoctors(
  entries: readonly ICampaignRosterEntry[],
): ICampaignRosterEntry[] {
  return entries.filter(
    (entry) => isDoctor(entry) && isRosterPilotDeployable(entry),
  );
}

/**
 * The doctor of every patient who has one today, by patient id. `beds` is the
 * most patients they can treat together, where theatres limit them.
 */
export function assignDoctors(
  entries: readonly ICampaignRosterEntry[],
  pilots: Pilots,
  options: ICampaignOptions,
  beds = Infinity,
): ReadonlyMap<string, ICampaignRosterEntry> {
  const doctors = workingDoctors(entries)
    .map((entry) => ({
      entry,
      beds: getDoctorCapacity(entry, options),
      skill: medicineTarget(entry, pilots.get(entry.pilotId) ?? null),
      patients: 0,
    }))
    .sort((a, b) => a.skill - b.skill);
  const assigned = new Map<string, ICampaignRosterEntry>();
  const patients = entries.filter(isRosterPilotRecovering);

  for (const patient of patients) {
    const chosen = doctors.find(
      ({ entry }) => entry.pilotId === patient.assignedDoctorId,
    );
    if (assigned.size >= beds) break;
    if (!chosen || chosen.patients >= chosen.beds) continue;
    chosen.patients += 1;
    assigned.set(patient.pilotId, chosen.entry);
  }
  for (const patient of patients) {
    if (assigned.size >= beds) break;
    if (assigned.has(patient.pilotId)) continue;
    const free = doctors.filter((doctor) => doctor.patients < doctor.beds);
    if (free.length === 0) break;
    // The sort above is by skill, so the better of two equally busy wins.
    const doctor = free.reduce((best, one) =>
      one.patients < best.patients ? one : best,
    );
    doctor.patients += 1;
    assigned.set(patient.pilotId, doctor.entry);
  }
  return assigned;
}

/** Who operates on this patient: the chosen doctor, or else the most skilled. */
export function surgeonFor(
  patient: ICampaignRosterEntry,
  entries: readonly ICampaignRosterEntry[],
  pilots: Pilots,
): ICampaignRosterEntry | undefined {
  const target = (entry: ICampaignRosterEntry) =>
    medicineTarget(entry, pilots.get(entry.pilotId) ?? null);
  const doctors = workingDoctors(entries)
    .filter(({ pilotId }) => pilotId !== patient.pilotId)
    .sort((a, b) => target(a) - target(b));
  return (
    doctors.find(({ pilotId }) => pilotId === patient.assignedDoctorId) ??
    doctors[0]
  );
}

/** Why nobody can operate on this injury, or undefined when somebody can. */
export function surgeryRefusal(
  patient: ICampaignRosterEntry,
  injuryId: string,
  entries: readonly ICampaignRosterEntry[],
  pilots: Pilots,
): string | undefined {
  const injury = patient.injuries?.find(({ id }) => id === injuryId);
  if (!injury?.permanent) return 'Only a permanent injury needs surgery.';
  if (injury.hasProsthetic) return 'Surgery has already helped this injury.';
  return surgeonFor(patient, entries, pilots)
    ? undefined
    : 'Hire a doctor first.';
}
