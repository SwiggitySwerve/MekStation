/** What the player decides about one person on the campaign roster. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot } from '@/types/pilot/PilotInterfaces';

import { leaveRefusal } from '@/lib/campaign/fatigue/fatigue';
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
import {
  leadershipRefusal,
  leadershipTraining,
} from '@/lib/campaign/turnover/leadership';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { usePilotStore } from '@/stores/usePilotStore';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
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

/** Send someone on leave, or call them back. */
export function setLeave(
  pilotId: string,
  onLeave: boolean,
): ICommandActionResult {
  return changePerson(pilotId, (entry, { campaign }) => {
    if (!onLeave)
      return entry.status === CampaignPilotStatus.OnLeave
        ? { status: CampaignPilotStatus.Active }
        : 'They are not on leave.';
    return (
      leaveRefusal(entry, campaign) ?? {
        status: CampaignPilotStatus.OnLeave,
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

/** People whose Leadership price is on its way to their pilot record. */
const payingForLeadership = new Set<string>();

/**
 * Spend experience on the next Leadership level. Someone with a pilot record
 * pays from it, by its server route; anyone else pays from their roster entry.
 * The level itself is kept on the roster entry.
 */
export async function trainLeadership(
  pilotId: string,
): Promise<ICommandActionResult> {
  let record: ILeadershipPrice | undefined;
  const result = changePerson(pilotId, (entry, { campaign, pilots }) => {
    const refusal = leadershipRefusal(entry);
    if (refusal) return refusal;
    const next = leadershipTraining(entry, campaign.options);
    if (!next) return 'Their Leadership is as high as it goes.';
    if (pilots.has(pilotId)) {
      record = {
        level: entry.leadership ?? 0,
        cost: next.cost,
        terms: {
          xpCostMultiplier: campaign.options.xpCostMultiplier,
          traits: entry.traits,
        },
      };
      return 'Paying from the pilot record.';
    }
    if (entry.xp < next.cost)
      return `They need ${next.cost} experience and have ${entry.xp}.`;
    return { leadership: next.level, xp: entry.xp - next.cost };
  });
  return record ? payFromRecord(pilotId, record) : result;
}

interface ILeadershipPrice {
  readonly level: number;
  readonly cost: number;
  readonly terms: object;
}

const recordXp = (pilotId: string) =>
  usePilotStore.getState().pilots.find(({ id }) => id === pilotId)?.career?.xp;

/**
 * Have the server take the price, then give the roster entry the level and
 * save it. When the answer is lost, the pilot record shows whether the price
 * was taken.
 */
async function payFromRecord(
  pilotId: string,
  { level, cost, terms }: ILeadershipPrice,
): Promise<ICommandActionResult> {
  if (payingForLeadership.has(pilotId))
    return { applied: false, reason: 'Already being paid for.' };
  payingForLeadership.add(pilotId);
  const { campaignId } = useCampaignRosterStore.getState();
  const giveLevel = async (): Promise<ICommandActionResult> => {
    const roster = useCampaignRosterStore.getState();
    if (roster.campaignId === campaignId) {
      roster.applyPilotPatches(new Map([[pilotId, { leadership: level + 1 }]]));
      useCampaignPersistenceStore.getState().markDirty();
      await useCampaignPersistenceStore.getState().saveCampaign();
    }
    return { applied: true };
  };
  const before = recordXp(pilotId);
  try {
    const response = await fetch(`/api/pilots/${pilotId}/train-leadership`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ level, campaign: terms }),
    });
    const answer = (await response.json()) as { error?: string };
    if (!response.ok)
      return {
        applied: false,
        reason: answer.error ?? 'Leadership was not raised.',
      };
    await usePilotStore.getState().loadPilots();
    return await giveLevel();
  } catch {
    await usePilotStore.getState().loadPilots();
    if (before !== undefined && recordXp(pilotId) === before - cost)
      return giveLevel();
    return { applied: false, reason: 'The pilot record could not be reached.' };
  } finally {
    payingForLeadership.delete(pilotId);
  }
}
