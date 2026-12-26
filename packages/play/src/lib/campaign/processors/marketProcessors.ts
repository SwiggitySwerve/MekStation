/**
 * Market Processors - Day pipeline processors for campaign market systems
 *
 * Three processors that integrate market generation into the day pipeline:
 * - createUnitMarketProcessor: Monthly unit market refresh (AtB style)
 * - personnelMarketProcessor: Daily personnel market generation
 * - contractMarketProcessor: Monthly contract market refresh (AtB style)
 *
 * Each processor checks its corresponding campaign option before running.
 *
 * @module lib/campaign/processors/marketProcessors
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import { campaignDay } from '@/lib/campaign/contracts/contractBattles';
import { followUpsToKeep } from '@/lib/campaign/contracts/followUpContract';
import { normalizeMarketOffers } from '@/lib/campaign/markets/offerLifecycle';
import {
  PERSONNEL_MARKET_STREAM_ID,
  generatePersonnelForDay,
  removeExpiredOffers,
} from '@/lib/campaign/markets/personnelMarket';
import { generateUnitOffers } from '@/lib/campaign/markets/unitMarket';
import { createDailyRandom } from '@/lib/campaign/utils/campaignRng';
import { buildPilotLookup } from '@/lib/campaign/utils/pilotLookup';
import { itemAt } from '@/utils/indexed';

import type { ICampaignDayStores } from '../campaignDayStores';
import type { IContractCrew } from '../contracts/contractBase';

import {
  type IDayProcessor,
  type IDayProcessorResult,
  DayPhase,
  type IDayEvent,
  isFirstOfMonth,
} from '../dayPipeline';

/** The company's people as the stores have them now. */
export const crewOf = (
  stores: Pick<ICampaignDayStores, 'roster' | 'vault'>,
): IContractCrew => ({
  entries: stores.roster.getState().pilots,
  pilots: buildPilotLookup(stores.vault.getState().pilots),
});

/**
 * Whether processing `date` draws new units, which needs the factions' tables
 * (loadStarMap).
 */
export function refreshesUnitMarket(campaign: ICampaign, date: Date): boolean {
  const method = campaign.options.unitMarketMethod;
  return isFirstOfMonth(date) && !!method && method !== 'none';
}

/**
 * Refreshes the unit market on the first of each month.
 *
 * Checks `campaign.options.unitMarketMethod` — skips if 'none' or undefined.
 * Only generates offers on the first day of the month using `isFirstOfMonth`.
 * The refresh REPLACES the previous pool (old offers expire at end of the
 * previous month by construction) and stores it on `campaign.unitMarket`.
 * `crewNow` answers who the company's people are on the day.
 */
export const createUnitMarketProcessor = (
  crewNow?: () => IContractCrew,
): IDayProcessor => ({
  id: 'unit-market',
  phase: DayPhase.MARKETS,
  displayName: 'Unit Market Refresh',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    campaign = normalizeMarketOffers(campaign, date);
    if (!refreshesUnitMarket(campaign, date)) {
      return { events: [], campaign };
    }

    // D-10: seeded per-(campaign, day, processor) stream, not Math.random.
    const offers = generateUnitOffers(
      campaign,
      createDailyRandom(campaign, date, 'unit-market'),
      crewNow?.(),
    );
    const events: IDayEvent[] = [
      {
        type: 'market_refresh',
        description: `Unit market refreshed with ${offers.length} offers`,
        severity: 'info',
        data: { market: 'unit', offerCount: offers.length },
      },
    ];

    // The line the day report shows (AbstractUnitMarket.java:263-266).
    if (campaign.options.reportMarketRestock && offers.length > 0) {
      events.push({
        type: 'unit_market_restock',
        description: `New units are on offer: ${offers.length}.`,
        severity: 'info',
      });
    }

    // D-7: store the generated pool where consumers (and persistence)
    // read it — a refresh replaces last month's expired offers wholesale.
    const updated: ICampaignWithCommand = { ...campaign, unitMarket: offers };
    return { events, campaign: updated };
  },
});

/**
 * Generates daily personnel market offers.
 *
 * Checks `campaign.options.personnelMarketStyle` — skips if 'disabled' or
 * undefined. Runs every day (personnel market refreshes daily). The day's
 * new candidates JOIN the existing pool on `campaign.personnelMarket`
 * (the surface the Personnel & Hiring page reads) after
 * offers past their expiration date are pruned via `removeExpiredOffers`.
 */
export const personnelMarketProcessor: IDayProcessor = {
  id: PERSONNEL_MARKET_STREAM_ID,
  phase: DayPhase.MARKETS,
  displayName: 'Personnel Market Refresh',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    campaign = normalizeMarketOffers(campaign, date);
    const style = campaign.options.personnelMarketStyle;
    if (!style || style === 'disabled') {
      return { events: [], campaign };
    }

    // D-10: seeded per-(campaign, day, processor) stream, not Math.random.
    const offers = generatePersonnelForDay(
      campaign,
      createDailyRandom(campaign, date, PERSONNEL_MARKET_STREAM_ID),
    );
    const events: IDayEvent[] = [
      {
        type: 'market_refresh',
        description: `Personnel market refreshed with ${offers.length} candidates`,
        severity: 'info',
        data: { market: 'personnel', offerCount: offers.length },
      },
    ];

    // D-7: prune expired carry-over offers, then append the day's new
    // candidates to the pool the hiring page reads.
    const extended = campaign as ICampaignWithCommand;
    // Preserve the existing expiry pass for co-op too: its saved source is
    // intentionally excluded from local recovery, not from daily expiry.
    const retained = removeExpiredOffers(
      extended.personnelMarket ?? [],
      itemAt(campaign.currentDate.toISOString().split('T'), 0),
    );
    const updated: ICampaignWithCommand = {
      ...campaign,
      personnelMarket: [...retained, ...offers],
    };
    return { events, campaign: updated };
  },
};

/**
 * Whether processing `date` draws new offers, which needs the star map
 * (loadStarMap). Offers drawn on that very day, when a campaign that starts on
 * a first opened its market, are this month's.
 */
export function refreshesContractMarket(
  campaign: ICampaign,
  date: Date,
): boolean {
  const method = campaign.options.contractMarketMethod;
  const { contractMarket }: ICampaignWithCommand = campaign;
  return (
    isFirstOfMonth(date) &&
    !!method &&
    method !== 'none' &&
    contractMarket?.drawnOn !== campaignDay(date)
  );
}

/**
 * Refreshes the contract market on the first of each month.
 *
 * Checks `campaign.options.contractMarketMethod`: undefined skips, and 'none'
 * takes the last month's offers away without new ones. Only generates contracts on the first day of the month using
 * `isFirstOfMonth`. The refresh REPLACES `campaign.contractMarket.offers`
 * and clears `declinedOfferIds` — per the `ICampaignContractMarket`
 * contract, declined offers stay hidden only "until the next
 * contractMarketProcessor refresh replaces the offers list". A follow-up made
 * since the last refresh stays once more (`followUpsToKeep`).
 */
export const createContractMarketProcessor = (
  stores?: Pick<ICampaignDayStores, 'roster' | 'vault'>,
): IDayProcessor => ({
  id: 'contract-market',
  phase: DayPhase.MARKETS,
  displayName: 'Contract Market Refresh',

  process(campaign: ICampaign, date: Date): IDayProcessorResult {
    campaign = normalizeMarketOffers(campaign, date);
    const method = campaign.options.contractMarketMethod;
    if (!isFirstOfMonth(date)) {
      return { events: [], campaign };
    }
    if (!refreshesContractMarket(campaign, date)) {
      const { contractMarket } = campaign as ICampaignWithCommand;
      if (method !== 'none' || !contractMarket?.offers.length)
        return { events: [], campaign };
      const closed: ICampaignWithCommand = {
        ...campaign,
        contractMarket: { offers: [], declinedOfferIds: [] },
      };
      return { events: [], campaign: closed };
    }

    // D-10: seeded stream threaded through the generator's trailing
    // RandomFn parameter (count/negotiator/standing keep their defaults).
    const contracts = generateAtBContracts(
      campaign,
      undefined,
      undefined,
      undefined,
      createDailyRandom(campaign, date, 'contract-market'),
      undefined,
      stores && crewOf(stores),
    );
    const events: IDayEvent[] = [
      {
        type: 'market_refresh',
        description: `Contract market refreshed with ${contracts.length} contracts`,
        severity: 'info',
        data: { market: 'contract', contractCount: contracts.length },
      },
    ];

    // D-7: a refresh starts a new market cycle — offers replaced,
    // declined ids reset so previously-hidden offers can reappear.
    const updated: ICampaignWithCommand = {
      ...campaign,
      contractMarket: {
        offers: [...followUpsToKeep(campaign, date), ...contracts],
        declinedOfferIds: [],
        drawnOn: campaignDay(date),
      },
    };
    return { events, campaign: updated };
  },
});
