/**
 * Who sells units in a month, and the order and dice of their rolls
 * (MekHQ e7adc2c6f AtBMonthlyUnitMarket.java:115-343).
 *
 * @module lib/campaign/markets/unitMarketSellers
 */

import type { ICampaign } from '@/types/campaign/Campaign';

import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { homeFactionCodes } from '@/lib/campaign/homeFaction';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { NO_FACTION } from '@/lib/starmap/factionData';
import { factionNameOf, isClanFaction } from '@/lib/starmap/factionNames';
import { CampaignType } from '@/types/campaign/CampaignType';
import {
  UnitMarketRarity,
  UnitMarketType,
} from '@/types/campaign/markets/marketTypes';

import type { IContractCrew } from '../contracts/contractBase';
import type { IUnitMarketDesign } from './unitMarketDesigns';

import { homeOf } from '../contracts/contractLocation';
import { pickRandom } from '../contracts/contractRandomHelpers';
import { unitRating } from '../turnover/modifiers/companyModifiers';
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
 * (AtBMonthlyUnitMarket.java:139). A Clan's factory sells them too (:308), but
 * no Clan small craft is listed.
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

type Kind = IUnitMarketDesign['kind'];

/** What a factory builds and how common it is, in the order MekHQ rolls it. */
type IFactoryLine = readonly (readonly [Kind, UnitMarketRarity])[];

/** AtBMonthlyUnitMarket.java:251-279, a step above list price. */
const FACTORY: IFactoryLine = [
  ['mech', UnitMarketRarity.RARE],
  ['fighter', UnitMarketRarity.RARE],
  ['vehicle', UnitMarketRarity.COMMON],
  ['conventionalFighter', UnitMarketRarity.UNCOMMON],
  ['battleArmor', UnitMarketRarity.RARE],
  ['infantry', UnitMarketRarity.UBIQUITOUS],
];
const FACTORY_PRICE = 2;

/** AtBMonthlyUnitMarket.java:289-306, for the Clan's own people. */
const CLAN_FACTORY: IFactoryLine = [
  ['mech', UnitMarketRarity.VERY_COMMON],
  ['fighter', UnitMarketRarity.COMMON],
  ['vehicle', UnitMarketRarity.UNCOMMON],
  ['battleArmor', UnitMarketRarity.VERY_COMMON],
  ['infantry', UnitMarketRarity.UBIQUITOUS],
];
const CLAN_FACTORY_PRICE = -4;

/** The unit rating B: people who are Regular on average (Campaign.java:5345). */
const FACTORY_RATING = 3;

/**
 * The factory's rolls. A Clan's factory sells to that Clan's companies in a
 * system it holds, whatever their experience; a Clan company that does not say
 * which Clan it is has none. Any other company needs the rating, and one
 * random holder of the system has to be no Clan (:246-250). Needs the star map
 * only where a factory could sell.
 */
function factoryRolls(
  campaign: ICampaign,
  day: string,
  crew: IContractCrew | undefined,
): readonly IUnitMarketRoll[] {
  const dice = createKeyedRandom(campaign, `unit-market-factory:${day}`);
  const rolls = (
    line: IFactoryLine,
    priceModifier: number,
    code: string,
  ): readonly IUnitMarketRoll[] =>
    line.map(([kind, rarity]) => ({
      marketType: UnitMarketType.FACTORY,
      rarity,
      priceModifier,
      faction: factionNameOf(code),
      kind,
      dice,
    }));
  if (campaign.campaignType === CampaignType.CLAN) {
    const own = homeFactionCodes(campaign);
    const held =
      own.length > 0
        ? homeOf(campaign).factionCodes.find((code) => own.includes(code))
        : undefined;
    return held ? rolls(CLAN_FACTORY, CLAN_FACTORY_PRICE, held) : [];
  }
  if (!crew || unitRating(crew.entries, crew.pilots) < FACTORY_RATING)
    return [];
  const holders = homeOf(campaign).factionCodes.filter(
    (code) => !NO_FACTION.includes(code),
  );
  if (holders.length === 0) return [];
  const holder = pickRandom(holders, dice);
  return isClanFaction(factionNameOf(holder))
    ? []
    : rolls(FACTORY, FACTORY_PRICE, holder);
}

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
  crew?: IContractCrew,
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
  // fighters, small craft and the factory follow all. A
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
    ...factoryRolls(campaign, day, crew),
  ];
}
