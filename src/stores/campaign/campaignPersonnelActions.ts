/** What the player decides about one person on the campaign roster. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  surgeryRefusal,
  workingDoctors,
} from '@/lib/campaign/medical/doctorCapacity';
import {
  isRosterPilotDeployable,
  isRosterPilotSalaryEligible,
} from '@/lib/campaign/personnel/statusRules';
import { secondJobsFor } from '@/lib/campaign/personnel/supportSkills';
import { staffTraining } from '@/lib/campaign/progression/serviceExperience';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';

import type { ICommandActionResult } from './campaignCommandActions';

import { rosterRefusal } from './campaignPilotAssignment';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export interface IPersonnelContext {
  readonly campaign: ICampaign;
  readonly entries: readonly ICampaignRosterEntry[];
  readonly pilots: ReadonlyMap<string, IPilot>;
}

/**
 * Change one person. `change` gives the new values, or a sentence that says
 * why it cannot be done.
 */
export function changePerson(
  pilotId: string,
  change: (
    entry: ICampaignRosterEntry,
    context: IPersonnelContext,
  ) => Partial<ICampaignRosterEntry> | string,
): ICommandActionResult {
  const refusal = rosterRefusal();
  const { campaign } = getCampaignStore().getState();
  if (refusal || !campaign)
    return { applied: false, reason: refusal ?? 'No campaign loaded' };
  const roster = useCampaignRosterStore.getState();
  const entry = roster.pilots.find((one) => one.pilotId === pilotId);
  if (!entry)
    return { applied: false, reason: 'That person is not on the roster.' };
  const patch = change(entry, {
    campaign,
    entries: roster.pilots,
    pilots: buildPilotLookup(usePilotStore.getState().pilots),
  });
  if (typeof patch === 'string') return { applied: false, reason: patch };
  roster.applyPilotPatches(new Map([[pilotId, patch]]));
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}

/** Choose a patient's doctor; without one the campaign picks the doctor. */
export function chooseDoctor(
  pilotId: string,
  doctorId: string | undefined,
): ICommandActionResult {
  return changePerson(pilotId, (_patient, { entries }) =>
    doctorId === undefined ||
    workingDoctors(entries).some(
      (doctor) => doctor.pilotId === doctorId && doctorId !== pilotId,
    )
      ? { assignedDoctorId: doctorId }
      : 'That doctor cannot work now.',
  );
}

/** Order surgery for the next day, or take the order back. */
export function orderSurgery(
  pilotId: string,
  injuryId: string,
  ordered: boolean,
): ICommandActionResult {
  return changePerson(pilotId, (patient, { entries, pilots }) => {
    const refusal = ordered
      ? surgeryRefusal(patient, injuryId, entries, pilots)
      : undefined;
    return (
      refusal ?? {
        injuries: patient.injuries?.map((injury) =>
          injury.id === injuryId
            ? { ...injury, surgeryOrdered: ordered }
            : injury,
        ),
      }
    );
  });
}

/**
 * Name the commander, who must be on active duty. There is one at most, so
 * the title leaves whoever had it.
 */
export function nameCommander(pilotId: string): ICommandActionResult {
  const result = changePerson(pilotId, (entry) =>
    isRosterPilotDeployable(entry)
      ? { isCommander: true }
      : 'Only someone on active duty can be the commander.',
  );
  if (!result.applied) return result;
  const roster = useCampaignRosterStore.getState();
  roster.applyPilotPatches(
    new Map(
      roster.pilots
        .filter((one) => one.isCommander && one.pilotId !== pilotId)
        .map((one) => [one.pilotId, { isCommander: false }]),
    ),
  );
  return result;
}

/** Leave the campaign without a commander. */
export function removeCommander(pilotId: string): ICommandActionResult {
  return changePerson(pilotId, (entry) =>
    entry.isCommander ? { isCommander: false } : 'They are not the commander.',
  );
}

/** Give someone a second job, or none. */
export function chooseSecondJob(
  pilotId: string,
  job: CampaignPersonnelRole | undefined,
): ICommandActionResult {
  return changePerson(pilotId, (entry) =>
    !isRosterPilotSalaryEligible(entry)
      ? 'They no longer serve here.'
      : job === undefined || secondJobsFor(entry).includes(job)
        ? { secondaryRole: job }
        : 'They cannot take that second job.',
  );
}

/** Spend a staff member's experience on the next level of their profession. */
export function trainStaff(pilotId: string): ICommandActionResult {
  return changePerson(pilotId, (entry, { campaign, pilots }) => {
    const next = pilots.has(pilotId)
      ? undefined
      : staffTraining(entry, campaign.options);
    if (!next || !isRosterPilotSalaryEligible(entry))
      return 'They cannot train further.';
    if (entry.xp < next.cost)
      return `They need ${next.cost} experience and have ${entry.xp}.`;
    return { experienceLevel: next.level, xp: entry.xp - next.cost };
  });
}
