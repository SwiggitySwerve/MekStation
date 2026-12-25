/**
 * Who sells units in a month, and the order and dice of their rolls
 * (MekHQ e7adc2c6f AtBMonthlyUnitMarket.java:115-343).
 *
 * @module lib/campaign/markets/unitMarketSellers
 */

import type { ICampaign } from '@/types/campaign/Campaign';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';

import type { IUnitMarketDesign } from './unitMarketDesigns';

import { getUnitMarketStandingModifier } from './marketStandingIntegration';

/** One roll of one seller for one kind of unit. */
export interface IUnitMarketRoll {
  readonly marketType: UnitMarketType;
  readonly rarity: UnitMarketRarity;
  readonly priceModifier: number;
  /** The faction whose units these are, for an employer or salvage roll. */
  readonly faction?: string;
  /** Added to the count for the employer's regard. */
  readonly standing?: number;
  readonly kind: IUnitMarketDesign['kind'];
  readonly dice: () => number;
}

/**
 * The civilian market, which sells support vehicles to every company, new and
 * a step above list price (AtBMonthlyUnitMarket.java:115-117,
 * UnitMarketType.java:181). MekHQ draws them by role from its faction's table;
 * this draws from the general list.
 */
const CIVILIAN_MARKET = {
  marketType: UnitMarketType.CIVILIAN,
  rarity: UnitMarketRarity.UBIQUITOUS,
  priceModifier: 2,
} as const;

/**
 * Small craft, which the open market alone sells
 * (AtBMonthlyUnitMarket.java:139; the Clan factory of :308 is not built).
 */
const SMALL_CRAFT_MARKET = {
  marketType: UnitMarketType.OPEN,
  rarity: UnitMarketRarity.RARE,
  priceModifier: 2,
} as const;

interface IUnitMarketSource {
  readonly marketType: UnitMarketType;
  readonly rarity: UnitMarketRarity;
  /** How common vehicles are where these 'Mechs are sold. */
  readonly vehicles: UnitMarketRarity;
  /** How common conventional fighters are there. */
  readonly conventional: UnitMarketRarity;
  readonly priceModifier: number;
  /** The faction whose units these are, for an employer or salvage roll. */
  readonly faction?: string;
  /** Added to the counts for the employer's regard. */
  readonly standing?: number;
}

/**
 * The black market, which sells to every company that is not Clan
 * (AtBMonthlyUnitMarket.java:317-344). MekHQ draws from the table of a faction
 * of the current system; this draws from the general list.
 */
const BLACK_MARKET: IUnitMarketSource = {
  marketType: UnitMarketType.BLACK_MARKET,
  rarity: UnitMarketRarity.VERY_RARE,
  vehicles: UnitMarketRarity.RARE,
  conventional: UnitMarketRarity.RARE,
  priceModifier: -8,
};

/** The markets that sell units to this campaign, apart from the black market. */
function unitMarketSources(campaign: ICampaign): readonly IUnitMarketSource[] {
  const sources: IUnitMarketSource[] = [
    {
      marketType: UnitMarketType.OPEN,
      rarity: UnitMarketRarity.UNCOMMON,
      vehicles: UnitMarketRarity.VERY_COMMON,
      conventional: UnitMarketRarity.COMMON,
      priceModifier: 1,
    },
  ];
  // Per contract: the employer's own units, then what it salvaged from the
  // enemy (AtBMonthlyUnitMarket.java:150-210, which rolls for one contract).
  for (const { employerId, targetId } of selectActiveContracts(campaign)) {
    const standing = getUnitMarketStandingModifier(campaign, employerId);
    for (const [faction, priceModifier, vehicles] of [
      [employerId, -1, UnitMarketRarity.COMMON],
      [targetId, 2, UnitMarketRarity.UNCOMMON],
    ] as const)
      sources.push({
        marketType: UnitMarketType.EMPLOYER,
        rarity: UnitMarketRarity.RARE,
        vehicles,
        conventional: UnitMarketRarity.UNCOMMON,
        priceModifier,
        faction,
        standing,
      });
  }
  if (campaign.campaignType !== CampaignType.CLAN) {
    sources.push({
      marketType: UnitMarketType.MERCENARY,
      rarity: UnitMarketRarity.UNCOMMON,
      vehicles: UnitMarketRarity.VERY_COMMON,
      conventional: UnitMarketRarity.UNCOMMON,
      priceModifier: campaign.campaignType === CampaignType.MERCENARY ? -1 : 1,
    });
  }
  return sources;
}

/** The month's rolls, in the order their offers are listed. */
export function unitMarketRolls(
  campaign: ICampaign,
  day: string,
  random: () => number,
): readonly IUnitMarketRoll[] {
  const sources = unitMarketSources(campaign);
  const mechsThenVehicles = (sellers: readonly IUnitMarketSource[]) => [
    ...sellers.map((one) => ({ ...one, kind: 'mech' as const, dice: random })),
    ...sellers.map((one) => ({
      ...one,
      rarity: one.vehicles,
      kind: 'vehicle' as const,
      dice: random,
    })),
  ];
  const blackMarket =
    campaign.campaignType === CampaignType.CLAN ? [] : [BLACK_MARKET];
  // Fighters and civilian vehicles each have dice of their own, so the 'Mech
  // and vehicle offers of a day do not depend on them.
  const fighterDice = createKeyedRandom(
    campaign,
    `unit-market-fighters:${day}`,
  );
  const civilianDice = createKeyedRandom(
    campaign,
    `unit-market-civilians:${day}`,
  );
  const armorDice = createKeyedRandom(campaign, `unit-market-armor:${day}`);
  const infantryDice = createKeyedRandom(
    campaign,
    `unit-market-infantry:${day}`,
  );
  const conventionalDice = createKeyedRandom(
    campaign,
    `unit-market-conventional-fighters:${day}`,
  );
  const smallCraftDice = createKeyedRandom(
    campaign,
    `unit-market-small-craft:${day}`,
  );
  // Vehicles roll after every 'Mech, and the black market after every other
  // seller of the two; fighters, civilians, squads, platoons, conventional
  // fighters and small craft follow all. A
  // seller's fighters and squads are as common as its 'Mechs, and every seller's
  // platoons are ubiquitous (AtBMonthlyUnitMarket.java:119-343).
  return [
    ...mechsThenVehicles(sources),
    ...mechsThenVehicles(blackMarket),
    ...[...sources, ...blackMarket].map((one) => ({
      ...one,
      kind: 'fighter' as const,
      dice: fighterDice,
    })),
    {
      ...CIVILIAN_MARKET,
      faction: undefined,
      standing: 0,
      kind: 'civilian' as const,
      dice: civilianDice,
    },
    ...[...sources, ...blackMarket].map((one) => ({
      ...one,
      kind: 'battleArmor' as const,
      dice: armorDice,
    })),
    ...[...sources, ...blackMarket].map((one) => ({
      ...one,
      rarity: UnitMarketRarity.UBIQUITOUS,
      kind: 'infantry' as const,
      dice: infantryDice,
    })),
    ...[...sources, ...blackMarket].map((one) => ({
      ...one,
      rarity: one.conventional,
      kind: 'conventionalFighter' as const,
      dice: conventionalDice,
    })),
    {
      ...SMALL_CRAFT_MARKET,
      kind: 'smallCraft' as const,
      dice: smallCraftDice,
    },
  ];
}
