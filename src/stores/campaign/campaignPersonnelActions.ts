/** What the player decides about one person on the campaign roster. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import {
  surgeryRefusal,
  workingDoctors,
} from '@/lib/campaign/medical/doctorCapacity';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { usePilotStore } from '@/stores/usePilotStore';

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
