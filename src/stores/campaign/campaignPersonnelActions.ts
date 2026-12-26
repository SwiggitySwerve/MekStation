/** What the player decides about one person on the campaign roster. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IPilot, IPilotSkills } from '@/types/pilot/PilotInterfaces';

import { leaveRefusal } from '@/lib/campaign/fatigue/fatigue';
import {
  surgeryRefusal,
  workingDoctors,
} from '@/lib/campaign/medical/doctorCapacity';
import { hasCrewTrade } from '@/lib/campaign/personnel/crewTrade';
import { crewOf } from '@/lib/campaign/personnel/pilotSeats';
import {
  isRosterPilotDeployable,
  isRosterPilotSalaryEligible,
  statusForWounds,
} from '@/lib/campaign/personnel/statusRules';
import { secondJobsFor } from '@/lib/campaign/personnel/supportSkills';
import {
  keptSkills,
  learnedSkills,
  tradeSkillStep,
} from '@/lib/campaign/personnel/tradeSkills';
import {
  learnableTrades,
  tradeCost,
} from '@/lib/campaign/personnel/tradeTraining';
import { heldTrade } from '@/lib/campaign/personnel/vehicleCrew';
import { staffTraining } from '@/lib/campaign/progression/serviceExperience';
import {
  type CommandSkill,
  commandSkillRefusal,
  commandSkillTraining,
} from '@/lib/campaign/turnover/commandSkills';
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
        ? { status: statusForWounds(entry) }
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
  return changePerson(pilotId, (entry, { campaign }) => {
    if (!isRosterPilotSalaryEligible(entry))
      return 'They no longer serve here.';
    if (job !== undefined && !secondJobsFor(entry).includes(job))
      return 'They cannot take that second job.';
    const { units, pilots } = useCampaignRosterStore.getState();
    const seat = units.find((unit) => crewOf(unit).includes(pilotId));
    const trade =
      seat &&
      heldTrade(seat, campaign.unitMaxStates?.[seat.unitId], pilots, pilotId);
    return trade &&
      hasCrewTrade(entry, trade) &&
      !hasCrewTrade({ ...entry, secondaryRole: job }, trade)
      ? `They crew ${seat.unitName} as ${trade}. Take them out of it first.`
      : { secondaryRole: job };
  });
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

/** People whose training price is on its way to their pilot record. */
const payingForTraining = new Set<string>();

/**
 * Spend experience on the next Leadership, Strategy or Tactics level. Someone with a
 * pilot record pays from it, by its server route; anyone else pays from their
 * roster entry. The level itself is kept on the roster entry.
 */
export async function trainCommandSkill(
  pilotId: string,
  skill: CommandSkill,
): Promise<ICommandActionResult> {
  let record: ITrainingPrice | undefined;
  const result = changePerson(pilotId, (entry, { campaign, pilots }) => {
    const refusal = commandSkillRefusal(entry);
    if (refusal) return refusal;
    const next = commandSkillTraining(skill, entry, campaign.options);
    if (!next) return 'This skill is as high as it goes.';
    if (pilots.has(pilotId)) {
      record = {
        cost: next.cost,
        route: 'train-command-skill',
        request: {
          skill,
          level: entry[skill] ?? 0,
          campaign: priceTerms(campaign, entry),
        },
        gain: () => ({ [skill]: next.level }),
        refused: 'The skill was not raised.',
      };
      return 'Paying from the pilot record.';
    }
    if (entry.xp < next.cost)
      return `They need ${next.cost} experience and have ${entry.xp}.`;
    return { [skill]: next.level, xp: entry.xp - next.cost };
  });
  return record ? payFromRecord(pilotId, record) : result;
}

/**
 * Learn a further crew trade, paid from the pilot record. It becomes their
 * second job unless they have one.
 */
export async function learnTrade(
  pilotId: string,
  trade: CampaignPersonnelRole,
): Promise<ICommandActionResult> {
  let record: ITrainingPrice | undefined;
  const result = changePerson(pilotId, (entry, { campaign, pilots }) => {
    const pilot = pilots.get(pilotId);
    if (
      !pilot ||
      !isRosterPilotSalaryEligible(entry) ||
      !learnableTrades(entry).includes(trade)
    )
      return 'They cannot learn that trade.';
    const terms = priceTerms(campaign, entry);
    record = {
      cost: tradeCost(entry, trade, pilot.skills, terms),
      route: 'learn-trade',
      request: {
        trade,
        person: tradesOf(entry),
        campaign: terms,
      },
      gain: (now) => ({
        ...learnedSkills(now, trade, terms),
        trades: [...(now.trades ?? []), trade],
        secondaryRole: now.secondaryRole ?? trade,
      }),
      refused: 'The trade was not learned.',
    };
    return 'Paying from the pilot record.';
  });
  return record ? payFromRecord(pilotId, record) : result;
}

/** Train one skill of a later trade by a level, paid from the pilot record. */
export async function trainTradeSkill(
  pilotId: string,
  skill: string,
): Promise<ICommandActionResult> {
  let record: ITrainingPrice | undefined;
  const result = changePerson(pilotId, (entry, { campaign, pilots }) => {
    const pilot = pilots.get(pilotId);
    const terms = priceTerms(campaign, entry);
    const step =
      pilot && isRosterPilotSalaryEligible(entry)
        ? tradeSkillStep(entry, skill, pilot.skills, terms)
        : undefined;
    if (!step || step.cost === undefined)
      return 'They cannot train that skill further.';
    const { cost, value } = step;
    record = {
      cost,
      route: 'train-trade-skill',
      request: { skill, person: tradesOf(entry), campaign: terms },
      gain: (now) => ({
        tradeSkills: { ...now.tradeSkills, [skill]: value - 1 },
      }),
      refused: 'The skill was not raised.',
    };
    return 'Paying from the pilot record.';
  });
  return record ? payFromRecord(pilotId, record) : result;
}

/**
 * Before the pilot record's skill is trained: save what the person's later
 * trades have of it now, so that only the first trade gets better. Returns why
 * that failed, or undefined.
 */
export async function keepLaterTrades(
  { id, skills }: Pick<IPilot, 'id' | 'skills'>,
  rating: keyof IPilotSkills,
): Promise<string | undefined> {
  const { campaign } = getCampaignStore().getState();
  const entry = useCampaignRosterStore
    .getState()
    .pilots.find(({ pilotId }) => pilotId === id);
  const kept =
    campaign && entry && keptSkills(entry, rating, skills, campaign.options);
  if (!kept?.tradeSkills) return undefined;
  const { applied, reason } = changePerson(id, () => kept);
  if (!applied) return reason;
  const saved = await useCampaignPersistenceStore.getState().saveCampaign();
  return saved.status === 'saved'
    ? undefined
    : 'The campaign could not be saved, so nothing was trained.';
}

const tradesOf = ({
  primaryRole,
  secondaryRole,
  trades,
  tradeSkills,
}: ICampaignRosterEntry) => ({
  primaryRole,
  secondaryRole,
  trades,
  tradeSkills,
});

export const priceTerms = (
  { options }: ICampaign,
  { traits }: ICampaignRosterEntry,
) => ({
  xpCostMultiplier: options.xpCostMultiplier,
  useTradeSkills: options.useTradeSkills,
  traits,
});

export interface ITrainingPrice {
  readonly cost: number;
  /** Under `/api/pilots/[id]/`. */
  readonly route: string;
  readonly request: object;
  /** What the roster entry gets for it. */
  readonly gain: (entry: ICampaignRosterEntry) => Partial<ICampaignRosterEntry>;
  /** Said when the server gives no reason. */
  readonly refused: string;
}

/**
 * Have the server take the price, then give the roster entry what it paid for
 * and save it.
 */
export async function payFromRecord(
  pilotId: string,
  { cost, route, request, gain, refused }: ITrainingPrice,
): Promise<ICommandActionResult> {
  if (payingForTraining.has(pilotId))
    return { applied: false, reason: 'Already being paid for.' };
  payingForTraining.add(pilotId);
  const { campaignId } = useCampaignRosterStore.getState();
  try {
    const { success, error } = await usePilotStore
      .getState()
      .payFromPilot(pilotId, route, request, cost);
    if (!success) return { applied: false, reason: error ?? refused };
    const roster = useCampaignRosterStore.getState();
    if (roster.campaignId === campaignId) {
      const entry = roster.pilots.find((one) => one.pilotId === pilotId);
      if (entry) roster.applyPilotPatches(new Map([[pilotId, gain(entry)]]));
      useCampaignPersistenceStore.getState().markDirty();
      await useCampaignPersistenceStore.getState().saveCampaign();
    }
    return { applied: true };
  } catch {
    return { applied: false, reason: 'The pilot record could not be reached.' };
  } finally {
    payingForTraining.delete(pilotId);
  }
}
