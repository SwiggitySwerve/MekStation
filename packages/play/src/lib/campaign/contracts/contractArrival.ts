/**
 * A contract starts on the day the company is where it is fought. Rules:
 * contracts/RULES.md, "The start".
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract, IMission } from '@/types/campaign/Mission';

import { isStarMapLoaded, starMap, systemNameOn } from '@/lib/starmap/starMap';
import { travelDaysTo } from '@/lib/starmap/travelDays';
import {
  hasContractLifecycleRule,
  hasContractStarted,
} from '@/types/campaign/ContractLifecycleRules';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { isContract } from '@/types/campaign/Mission';

import type { IDayEvent } from '../dayPipeline';

import { addCampaignDays, nextCampaignDay } from '../campaignCalendar';
import { campaignDay } from './contractBattles';
import { newContractRules } from './contractCompletion';
import { contractLengthToDays } from './contractLength';

const DAY_MS = 86_400_000;

export interface IWayToContract {
  /** Whole days until the company can be there; 0 when it is. */
  readonly days: number;
  /** No JumpShip gets there: the start is looked at again in a month. */
  readonly unreachable?: true;
}

/**
 * How long the company needs from where it is to the contract's system, as if
 * the contract were signed: its employer may lend a command circuit, and its
 * system is open to the company. A system the map does not know counts as
 * reached. Needs the star map (loadStarMap).
 */
export function wayToContract(
  campaign: ICampaign,
  contract: IContract,
): IWayToContract {
  const map = starMap();
  const target = map.resolveId(contract.systemId);
  if (target === undefined) return { days: 0 };
  const { arrivesOn, currentDate, currentSystemId = 'terra' } = campaign;
  if (target === (map.resolveId(currentSystemId) ?? 'terra'))
    return {
      days: arrivesOn
        ? Math.max(
            0,
            Math.ceil((Date.parse(arrivesOn) - currentDate.getTime()) / DAY_MS),
          )
        : 0,
    };
  const signed: IMission = { ...contract, status: MissionStatus.ACTIVE };
  const days = travelDaysTo(
    {
      ...campaign,
      missions: new Map(campaign.missions).set(signed.id, signed),
    },
    target,
  );
  return days === undefined
    ? { days: contractLengthToDays(1), unreachable: true }
    : { days };
}

/** Why no battle of this mission can start on `date`, if its contract waits. */
export const unstartedContractRefusal = (
  mission: IMission | undefined,
  date: Date,
): string | undefined =>
  mission && isContract(mission) && !hasContractStarted(mission, date)
    ? `This contract has not started. Its battles come once the company is at ${systemNameOn(mission.systemId, date)}.`
    : undefined;

/** The dates of a contract that lasts `termDays` and starts on `start`. */
const datesFrom = (
  start: Date,
  termDays: number,
): Pick<IContract, 'startDate' | 'endDate'> => ({
  startDate: start.toISOString(),
  endDate: addCampaignDays(start, termDays).toISOString(),
});

/**
 * `offer` as it is signed today: the contract rules, and the time it runs from
 * the day the company can be there, whether or not it sets off at once (MekHQ
 * e7adc2c6f ContractAutomation.java:117-122). An offer without usable dates
 * keeps the old rules. Without the star map the contract starts today, and the
 * day step (`moveUnreachedStarts`) puts that right as the day closes.
 */
export function signedContract(
  campaign: ICampaign,
  offer: IContract,
): IContract {
  const rules = newContractRules(offer, campaign.options);
  if (!rules.lifecycle) return offer;
  const days = isStarMapLoaded() ? wayToContract(campaign, offer).days : 0;
  return {
    ...offer,
    ...datesFrom(
      addCampaignDays(campaign.currentDate, days),
      rules.lifecycle.termDays,
    ),
    ...rules,
  };
}

const waitsForArrival = (mission: IMission): mission is IContract =>
  isContract(mission) &&
  mission.status === MissionStatus.ACTIVE &&
  hasContractLifecycleRule(mission, 'startsOnArrival');

/** Whether the days of this campaign ask where a contract's company is. */
export const contractStartsNeedStarMap = (campaign: ICampaign): boolean =>
  Array.from(campaign.missions.values()).some(waitsForArrival);

/**
 * As a day closes, the contracts that would run tomorrow although the company
 * will not be there: they start over on the day it can be, and last as long as
 * signed (MekHQ e7adc2c6f CampaignNewDayManager.java:2230-2258). A start still
 * ahead stays, or it would move away with every day of a recharge. A contract
 * whose end has come keeps its dates. Needs the star map (loadStarMap) when
 * `contractStartsNeedStarMap`.
 */
export function moveUnreachedStarts(campaign: ICampaign): {
  readonly missions: ReadonlyMap<string, IMission>;
  readonly events: readonly IDayEvent[];
} {
  const today = campaign.currentDate;
  const tomorrow = nextCampaignDay(today);
  const missions = new Map(campaign.missions);
  const events: IDayEvent[] = [];
  for (const contract of campaign.missions.values()) {
    if (
      !waitsForArrival(contract) ||
      !contract.lifecycle ||
      !hasContractStarted(contract, tomorrow) ||
      new Date(contract.endDate ?? '') <= tomorrow
    )
      continue;
    const { days, unreachable } = wayToContract(
      { ...campaign, currentDate: tomorrow },
      contract,
    );
    if (days === 0) continue;
    const moved: IContract = {
      ...contract,
      ...datesFrom(
        addCampaignDays(tomorrow, days),
        contract.lifecycle.termDays,
      ),
    };
    missions.set(moved.id, moved);
    const world = systemNameOn(contract.systemId, today);
    const why = unreachable
      ? `no JumpShip can reach ${world}`
      : hasContractStarted(contract, today)
        ? `the company has left ${world}`
        : `the company is not at ${world} yet`;
    events.push({
      type: 'contract_dates_moved',
      description: `Contract "${contract.name}" now starts on ${campaignDay(new Date(moved.startDate!))}, because ${why}. It lasts as long as before.`,
      severity: 'warning',
      data: { contractId: contract.id, startDate: moved.startDate },
    });
  }
  return { missions, events };
}
