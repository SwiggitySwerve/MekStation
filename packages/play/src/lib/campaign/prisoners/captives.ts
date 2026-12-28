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
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';

import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';
import { statusForWounds } from '@/lib/campaign/personnel/statusRules';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  isTerminalMissionStatus,
  MissionStatus,
} from '@/types/campaign/enums/MissionStatus';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';
import { GameSide } from '@/types/gameplay';
import { itemAt } from '@/utils/indexed';

import { isClanFaction } from '../../starmap/factionNames';
import { homeFaction } from '../homeFaction';
import { createDailyRandom, type RandomFn } from '../utils/campaignRng';
import { captureContract, isFound, leftOnField } from './capture';
import { drawIds } from './effects';
import { capturingForce, defectionChance, factionKind, rollFate } from './fate';
import {
  hasActiveContract,
  isMonthlyOfferMade,
  offeredCount,
  RANSOM_VALUES,
} from './ransom';

type RosterPatches = ReadonlyMap<string, Partial<ICampaignRosterEntry>>;

/** The enemy asks ten times a person's value during a contract (PrisonerRansomEvent.java:59, e7adc2c). */
const CAPTIVE_RANSOM_MULTIPLIER = 10;

/** Someone of ours who will never come back from being taken. */
export interface ILostPerson {
  readonly pilotId: string;
  /** What their roster entry says from now on. */
  readonly patch: Pick<ICampaignRosterEntry, 'status' | 'departureReason'>;
  /** The day report's sentence. */
  readonly news: string;
}

/**
 * The faction one of ours is from: a recruit keeps theirs, and everyone else
 * is of the faction the campaign serves, or of the company's kind when it names
 * none.
 */
function originOf(entry: ICampaignRosterEntry, campaign: ICampaign): string {
  if (entry.originFaction !== undefined) return entry.originFaction;
  const home = homeFaction(campaign);
  if (home !== undefined) return home;
  const own = capturingForce(campaign);
  return own === CampaignType.CLAN
    ? 'Clan'
    : own === CampaignType.MERCENARY
      ? 'Mercenary'
      : '';
}

/**
 * What one of ours does in the enemy's hands, if anything but wait there:
 * seppuku, bondsref, becoming the enemy's bondsman or changing sides
 * (CapturePrisoners.java:335-390,478-499, e7adc2c). A Clan warrior who would
 * change sides becomes a bondsman.
 */
function lostForGood(
  campaign: ICampaign,
  entry: ICampaignRosterEntry,
  enemy: string,
  random: RandomFn,
): ILostPerson | undefined {
  const origin = originOf(entry, campaign);
  const captor = factionKind(enemy);
  const year = campaign.currentDate.getUTCFullYear();
  const fate = rollFate(origin, captor, year, random);
  const defects =
    fate === 'prisoner' &&
    Math.floor(random() * defectionChance(origin, captor)) === 0;
  if (fate === 'prisoner' && !defects) return undefined;
  const { pilotId, pilotName } = entry;
  const lost = (
    status: CampaignPilotStatus,
    departureReason: string,
    news: string,
  ): ILostPerson => ({
    pilotId,
    patch: { status, departureReason },
    news,
  });
  if (fate === 'seppuku' || fate === 'bondsref')
    return lost(
      CampaignPilotStatus.KIA,
      `performed ${fate}`,
      `${pilotName} performed ${fate} rather than be held by ${enemy}.`,
    );
  return fate === 'bondsman' || isClanFaction(origin)
    ? lost(
        CampaignPilotStatus.MIA,
        'become an enemy bondsman',
        `${pilotName} is now a bondsman of ${enemy} and will not return.`,
      )
    : lost(
        CampaignPilotStatus.Deserted,
        'defected',
        `${pilotName} changed sides to ${enemy}.`,
      );
}

/**
 * Our people the enemy takes in this battle. Needs a contract and both
 * prisoner options on. After a defeat, whoever is left on the field is searched
 * for, in the cockpit too (CapturePrisoners.java:449-469); our rule: those not
 * found walk home. A squad that was carried off needs no search and is taken
 * unless the company `holdsField`, win or draw. Not in co-op, where people
 * belong to several players. The rolls follow
 * the day and the place on the roster: match and pilot ids differ when the
 * same campaign is played again. Someone taken is held, or lost for good on
 * dice of their own, so that who is taken rolls as before. `crewDeltas` says
 * how each of a crew besides the driver came out.
 */
export function captureOwnPeople(
  campaign: ICampaign,
  outcome: ICombatOutcome,
  roster: readonly ICampaignRosterEntry[],
  crewDeltas: readonly IUnitCombatDelta[],
  holdsField: boolean,
): {
  readonly held: readonly ICapturedPerson[];
  readonly lost: readonly ILostPerson[];
} {
  const contract = captureContract(campaign, outcome);
  if (
    !contract ||
    campaign.options.allowPilotCapture === false ||
    campaign.coopSession
  )
    return { held: [], lost: [] };
  const beaten = outcome.report.winner === GameSide.Opponent;
  const already = campaign.capturedPeople ?? [];
  const lost: ILostPerson[] = [];
  const held = [...outcome.unitDeltas, ...crewDeltas].flatMap(
    (delta): ICapturedPerson[] => {
      const pilotId = delta.pilotRef ?? delta.unitId;
      const place = roster.findIndex((entry) => entry.pilotId === pilotId);
      if (
        delta.side !== GameSide.Player ||
        place < 0 ||
        itemAt(roster, place).status === CampaignPilotStatus.KIA ||
        already.some((one) => one.pilotId === pilotId) ||
        !leftOnField(outcome, delta)
      )
        return [];
      const taken =
        readDeltaExitReason(outcome, delta) === 'captured'
          ? !holdsField
          : beaten &&
            isFound(
              createDailyRandom(
                campaign,
                campaign.currentDate,
                `captive:${place}`,
              ),
            );
      if (!taken) return [];
      const gone = lostForGood(
        campaign,
        itemAt(roster, place),
        contract.targetId,
        createDailyRandom(
          campaign,
          campaign.currentDate,
          `captive:${place}:fate`,
        ),
      );
      if (gone) {
        lost.push(gone);
        return [];
      }
      return [
        {
          pilotId,
          faction: contract.targetId,
          capturedOn: campaign.currentDate.toISOString().slice(0, 10),
          contractId: contract.id,
        },
      ];
    },
  );
  return { held, lost };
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

/**
 * The enemy's monthly offer, unless the contract of somebody in it is over:
 * from then on they are sold at their plain value, a tenth of the ransom.
 */
export function openCaptiveOffer(
  campaign: Pick<
    ICampaign,
    'missions' | 'capturedPeople' | 'capturedRansomOffer'
  >,
): ICapturedRansomOffer | undefined {
  const offer = campaign.capturedRansomOffer;
  return campaign.capturedPeople?.some(
    (one) =>
      offer?.pilotIds.includes(one.pilotId) && isContractOver(campaign, one),
  )
    ? undefined
    : offer;
}

/** The roster change for people who come home: their wounds still count. */
export function homecoming(
  pilotIds: readonly string[],
  roster: readonly ICampaignRosterEntry[],
): RosterPatches {
  return new Map(
    roster
      .filter((entry) => pilotIds.includes(entry.pilotId))
      .map((entry) => [entry.pilotId, { status: statusForWounds(entry) }]),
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
  const pilotIds = drawIds(pool, offeredCount(pool.length), random);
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
