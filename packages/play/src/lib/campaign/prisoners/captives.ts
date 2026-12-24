/**
 * The company's own people in enemy hands: who is taken after a lost contract
 * battle, what the enemy asks for them and how they come home.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type {
  ICapturedPerson,
  ICapturedRansomOffer,
} from '@/types/campaign/Prisoner';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import { CampaignPilotStatus } from '@/types/campaign/CampaignInterfaces';
import {
  isTerminalMissionStatus,
  MissionStatus,
} from '@/types/campaign/enums/MissionStatus';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { GameSide } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { createDailyRandom, type RandomFn } from '../utils/campaignRng';
import { captureContract, isFound, leftOnField } from './capture';
import {
  hasActiveContract,
  isMonthlyOfferMade,
  offeredCount,
  RANSOM_VALUES,
} from './ransom';

type RosterPatches = ReadonlyMap<string, Partial<ICampaignRosterEntry>>;

/** The enemy asks ten times a person's value during a contract (PrisonerRansomEvent.java:59, e7adc2c). */
const CAPTIVE_RANSOM_MULTIPLIER = 10;

/**
 * Our people the enemy takes in this battle. Needs a contract, a defeat and
 * both prisoner options on. Whoever is left on the field is searched for, in the
 * cockpit too (CapturePrisoners.java:449-469); our rule: those not found walk
 * home. Not in co-op, where people belong to several players. The rolls follow
 * the day and the place on the roster: match and pilot ids differ when the
 * same campaign is played again.
 */
export function captureOwnPeople(
  campaign: ICampaign,
  outcome: ICombatOutcome,
  roster: readonly ICampaignRosterEntry[],
): readonly ICapturedPerson[] {
  const contract = captureContract(campaign, outcome);
  if (
    !contract ||
    campaign.options.allowPilotCapture === false ||
    campaign.coopSession ||
    outcome.report.winner !== GameSide.Opponent
  )
    return [];
  const held = campaign.capturedPeople ?? [];
  return outcome.unitDeltas.flatMap((delta): ICapturedPerson[] => {
    const pilotId = delta.pilotRef ?? delta.unitId;
    const place = roster.findIndex((entry) => entry.pilotId === pilotId);
    if (
      delta.side !== GameSide.Player ||
      place < 0 ||
      held.some((one) => one.pilotId === pilotId) ||
      !leftOnField(outcome, delta) ||
      !isFound(
        createDailyRandom(campaign, campaign.currentDate, `captive:${place}`),
      )
    )
      return [];
    return [
      {
        pilotId,
        faction: contract.targetId,
        capturedOn: campaign.currentDate.toISOString().slice(0, 10),
        contractId: contract.id,
      },
    ];
  });
}

/** What these people are worth; a regular's value where no level is known. */
export function captiveValue(
  pilotIds: readonly string[],
  roster: readonly ICampaignRosterEntry[],
): number {
  return roster
    .filter((entry) => pilotIds.includes(entry.pilotId))
    .reduce(
      (sum, entry) =>
        sum +
        RANSOM_VALUES[entry.experienceLevel ?? MarketExperienceLevel.REGULAR],
      0,
    );
}

/** Their contract is over, so the enemy sells them at their plain value. */
export function isContractOver(
  campaign: Pick<ICampaign, 'missions'>,
  captive: ICapturedPerson,
): boolean {
  const mission = campaign.missions.get(captive.contractId);
  return !mission || isTerminalMissionStatus(mission.status);
}

/** The roster change for people who come home: their wounds still count. */
export function homecoming(
  pilotIds: readonly string[],
  roster: readonly ICampaignRosterEntry[],
): RosterPatches {
  return new Map(
    roster
      .filter((entry) => pilotIds.includes(entry.pilotId))
      .map((entry) => [
        entry.pilotId,
        {
          status:
            entry.wounds >= 5
              ? CampaignPilotStatus.Critical
              : entry.wounds > 0 || entry.recoveryTime > 0
                ? CampaignPilotStatus.Wounded
                : CampaignPilotStatus.Active,
        },
      ]),
  );
}

/** The campaign fields after these people left enemy hands; their offer goes too. */
export function withoutCaptives(
  campaign: Pick<ICampaign, 'capturedPeople' | 'capturedRansomOffer'>,
  gone: readonly string[],
): Pick<ICampaign, 'capturedPeople' | 'capturedRansomOffer'> {
  const left = (campaign.capturedPeople ?? []).filter(
    ({ pilotId }) => !gone.includes(pilotId),
  );
  const offer = campaign.capturedRansomOffer;
  return {
    capturedPeople: left.length ? left : undefined,
    capturedRansomOffer: offer?.pilotIds.some((id) => gone.includes(id))
      ? undefined
      : offer,
  };
}

/**
 * The monthly offer: a random tenth, at least one, and only what the company
 * can pay (PrisonerRansomEvent.java:93-110, e7adc2c).
 */
function monthlyCaptiveOffer(
  campaign: ICampaign,
  roster: readonly ICampaignRosterEntry[],
  offeredOn: string,
  random: RandomFn,
): ICapturedRansomOffer | undefined {
  const pool = (campaign.capturedPeople ?? [])
    .filter((one) => !isContractOver(campaign, one))
    .map(({ pilotId }) => pilotId);
  if (
    !pool.length ||
    !hasActiveContract(campaign) ||
    !isMonthlyOfferMade(random)
  )
    return undefined;
  const pilotIds = Array.from({ length: offeredCount(pool.length) }, () =>
    itemAt(pool.splice(Math.floor(random() * pool.length), 1), 0),
  );
  const amount = captiveValue(pilotIds, roster) * CAPTIVE_RANSOM_MULTIPLIER;
  return amount <= campaign.finances.balance.amount
    ? { pilotIds, amount, offeredOn }
    : undefined;
}

/**
 * One campaign day for our people in enemy hands. A contract that ends well
 * frees them (PrisonerMissionEndEvent.java:328-331; our rule: the enemy never
 * kills them). On the 1st the last offer lapses and a new one may arrive.
 */
export function processCaptiveDay(
  campaign: ICampaign,
  date: Date,
  roster: readonly ICampaignRosterEntry[],
): {
  readonly campaign: ICampaign;
  readonly freed: readonly string[];
} {
  const captives = campaign.capturedPeople ?? [];
  if (!captives.length) return { campaign, freed: [] };
  const missing = new Set(
    roster
      .filter(({ status }) => status === CampaignPilotStatus.MIA)
      .map(({ pilotId }) => pilotId),
  );
  const freed = captives
    .filter(({ pilotId, contractId }) => {
      const status = campaign.missions.get(contractId)?.status;
      return (
        missing.has(pilotId) &&
        (status === MissionStatus.SUCCESS || status === MissionStatus.PARTIAL)
      );
    })
    .map(({ pilotId }) => pilotId);
  // Someone dismissed while in enemy hands is no longer ours to buy back.
  const gone = captives
    .map(({ pilotId }) => pilotId)
    .filter((id) => !missing.has(id) || freed.includes(id));
  let next = gone.length
    ? { ...campaign, ...withoutCaptives(campaign, gone) }
    : campaign;
  const day = date.toISOString().slice(0, 10);
  if (day.endsWith('-01') && next.capturedRansomOffer?.offeredOn !== day) {
    const offer = monthlyCaptiveOffer(
      next,
      roster,
      day,
      createDailyRandom(campaign, date, 'captives'),
    );
    if (offer || next.capturedRansomOffer)
      next = { ...next, capturedRansomOffer: offer };
  }
  return { campaign: next, freed };
}
