/**
 * Unit Market - monthly 'Mech and vehicle offers and buying one.
 *
 * Which markets sell them, how many and at what price follow MekHQ e7adc2c6f
 * AtBMonthlyUnitMarket.java:88-345 and UnitMarketType.java:142-183, and how the
 * black market cheats a buyer follows UnitMarketPane.java:501-518. Neither
 * factory market sells: one needs a company rating (AtBMonthlyUnitMarket.java:246)
 * and the Clan one needs to know which Clan the company is (286-288); the game
 * records neither. Nor does the civilian market: it sells support vehicles, which
 * have no price. The employer's roll draws from its
 * own unit table and the salvage roll from the enemy's, where the game has one; no
 * table names vehicles, so those come from the general list.
 *
 * The quality of an offer is `offerQuality`; the price does not depend on it.
 * With standing changing the unit market, the employer's regard adds to the
 * counts of its contract's two markets.
 *
 * A campaign with unit price settings multiplies an offer by the one for its
 * technology and group, when the offer is made (UnitMarketOffer.java:140-165).
 *
 * @module lib/campaign/markets/unitMarket
 */

import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IUnitMarketOffer } from '@/types/campaign/markets/marketTypes';
import type { PartQuality } from '@/types/campaign/quality/PartQuality';

import { selectUnitFromRAT } from '@/constants/scenario/rats';
import { selectActiveContracts } from '@/lib/campaign/campaignCommandSelectors';
import { ownUnitTable } from '@/lib/campaign/factionUnitTables';
import { createKeyedRandom } from '@/lib/campaign/utils/campaignRng';
import { unitPriceTech } from '@/lib/finances/equipmentPrice';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { groupMayBuy, statedMultiplier } from '@/lib/finances/priceSettings';
import { CampaignType } from '@/types/campaign/CampaignType';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import {
  UnitMarketRarity,
  UnitMarketType,
  RARITY_VALUES,
  MARKET_TYPE_QUALITY,
} from '@/types/campaign/markets/marketTypes';
import { Money } from '@/types/campaign/Money';
import { unitPriceGroup } from '@/types/campaign/options/priceGroups';
import { NEW_UNIT_MAINTENANCE } from '@/types/campaign/quality/IUnitQuality';
import { itemAt } from '@/utils/indexed';

import { getUnitMarketStandingModifier } from './marketStandingIntegration';
import {
  boughtUnitId,
  marketFundsRefusal,
  purchaseTransactionId,
  unitOfferRefusal,
  unitTradeRefusal,
} from './offerLifecycle';
import {
  rollUnitTransitDays,
  unitArrivalDay,
  unitDeliveryDays,
} from './unitDelivery';
import {
  UNIT_MARKET_DESIGNS,
  type IUnitMarketDesign,
} from './unitMarketDesigns';
import { offerQuality } from './unitQuality';

// =============================================================================
// Types
// =============================================================================

/** Random number generator function type. Returns a number in [0, 1). */
export type RandomFn = () => number;

// =============================================================================
// Constants
// =============================================================================

/** Price modifier lookup table: 2d6 roll -> modifier value. */
const PRICE_MODIFIER_TABLE: ReadonlyArray<{
  maxRoll: number;
  modifier: number;
}> = [
  { maxRoll: 2, modifier: 3 },
  { maxRoll: 3, modifier: 2 },
  { maxRoll: 5, modifier: 1 },
  { maxRoll: 8, modifier: 0 },
  { maxRoll: 10, modifier: -1 },
  { maxRoll: 11, modifier: -2 },
  { maxRoll: 12, modifier: -3 },
];

/** Percentage step per modifier point. */
const PRICE_MODIFIER_STEP = 5;

/** Base price percentage (100% = no markup/discount). */
const BASE_PRICE_PERCENT = 100;

/**
 * Only a Clan company is offered Clan units before this day (MekHQ e7adc2c6f
 * AbstractUnitMarket.java:227-230, MHQConstants.java:600).
 */
const BATTLE_OF_TUKAYYID = Date.UTC(3052, 4, 21);

// =============================================================================
// Core Functions
// =============================================================================

/**
 * Calculate the number of items available for a given rarity.
 *
 * Formula: max(0, d6roll + RARITY_VALUES[rarity] + modifier - 3)
 * where d6roll = floor(random() * 6) + 1 and `modifier` is the campaign's
 * Units On Offer setting (AtBMonthlyUnitMarket.java:113, 387-396).
 */
export function calculateItemCount(
  rarity: UnitMarketRarity,
  random: RandomFn,
  modifier = 0,
): number {
  const d6roll = Math.floor(random() * 6) + 1;
  return Math.max(0, d6roll + RARITY_VALUES[rarity] + modifier - 3);
}

/**
 * Calculate price as a percentage of base cost using 2d6 roll.
 *
 * Roll mapping: <=2 -> +3, 3 -> +2, 4-5 -> +1, 6-8 -> 0, 9-10 -> -1, 11 -> -2, 12 -> -3.
 * Returns 100 + (modifier * 5); the market's own modifier is added to the roll's.
 */
export function calculatePricePercent(
  random: RandomFn,
  marketModifier = 0,
): number {
  const d1 = Math.floor(random() * 6) + 1;
  const d2 = Math.floor(random() * 6) + 1;
  const roll = d1 + d2;

  let modifier = 0;
  for (const entry of PRICE_MODIFIER_TABLE) {
    if (roll <= entry.maxRoll) {
      modifier = entry.modifier;
      break;
    }
  }

  return BASE_PRICE_PERCENT + (marketModifier + modifier) * PRICE_MODIFIER_STEP;
}

/**
 * Get the quality grade for a market type.
 *
 * BLACK_MARKET is 'A' on one or two of a d6 and 'F' otherwise
 * (UnitMarketType.java:180). All others use the constant.
 */
export function getMarketTypeQuality(
  marketType: UnitMarketType,
  random: RandomFn,
): string {
  if (marketType === UnitMarketType.BLACK_MARKET) {
    return random() < 1 / 3 ? 'A' : 'F';
  }
  return MARKET_TYPE_QUALITY[marketType];
}

/**
 * Get the ISO date string for the last day of the month containing the given date.
 */
export function getEndOfMonth(date: Date): string {
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const lastDay = new Date(Date.UTC(year, month + 1, 0));
  return itemAt(lastDay.toISOString().split('T'), 0);
}

interface IUnitMarketSource {
  readonly marketType: UnitMarketType;
  readonly rarity: UnitMarketRarity;
  /** How common vehicles are where these 'Mechs are sold. */
  readonly vehicles: UnitMarketRarity;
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
  priceModifier: -8,
};

/** The markets that sell units to this campaign, apart from the black market. */
function unitMarketSources(campaign: ICampaign): readonly IUnitMarketSource[] {
  const sources: IUnitMarketSource[] = [
    {
      marketType: UnitMarketType.OPEN,
      rarity: UnitMarketRarity.UNCOMMON,
      vehicles: UnitMarketRarity.VERY_COMMON,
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
      priceModifier: campaign.campaignType === CampaignType.MERCENARY ? -1 : 1,
    });
  }
  return sources;
}

/**
 * A draw of one design for a roll: by the weights of the faction's own table,
 * else evenly from the general list of the company's technology. Both sell a
 * design only from its introduction year. Absent when there is nothing to sell.
 * A draw gives nothing for a design whose group the campaign may not buy
 * (`groupMayBuy`, which reads the Clan and Inner Sphere limits, with or without
 * a roll for parts; AbstractUnitMarket.java:200-207), or for a Clan design when
 * a company that is not Clan may not be offered one yet.
 */
function designDraw(
  campaign: ICampaign,
  vehicles: boolean,
  faction: string | undefined,
  random: RandomFn,
): (() => IUnitMarketDesign | undefined) | undefined {
  const isClan = campaign.campaignType === CampaignType.CLAN;
  const tooEarly =
    !isClan && campaign.currentDate.getTime() < BATTLE_OF_TUKAYYID;
  const offerable = (drawn: IUnitMarketDesign) =>
    (drawn.clan && tooEarly) ||
    !groupMayBuy(campaign.options, unitPriceGroup(drawn), unitPriceTech(drawn))
      .value
      ? undefined
      : drawn;
  const year = campaign.currentDate.getUTCFullYear();
  const built = new Map(
    UNIT_MARKET_DESIGNS.filter(
      (one) => one.year <= year && !!one.vehicle === vehicles,
    ).map((one) => [one.id, one] as const),
  );
  const table = faction ? ownUnitTable(faction, year) : undefined;
  const entries = table?.entries.filter((one) => built.has(one.sourceUnitId));
  if (table && entries?.length) {
    const sold = { ...table, entries };
    return () =>
      offerable(
        built.get(selectUnitFromRAT(sold, undefined, random).sourceUnitId)!,
      );
  }
  const general = Array.from(built.values()).filter(
    ({ clan, tableOnly }) => clan === isClan && !tableOnly,
  );
  if (general.length === 0) return undefined;
  return () =>
    offerable(itemAt(general, Math.floor(random() * general.length)));
}

/**
 * A design's price new in this campaign. A save from before the unit price
 * settings never multiplied an offer, and still does not.
 */
function newOfferPrice(
  { options }: ICampaign,
  design: IUnitMarketDesign,
): number {
  const stated = statedMultiplier(
    options,
    unitPriceGroup(design),
    unitPriceTech(design),
  );
  return design.baseCost * (stated?.value ?? 1);
}

/**
 * The offers of one month. Ids come from the campaign's day, so the same day
 * run again makes the same offers.
 */
export function generateUnitOffers(
  campaign: ICampaign,
  random: RandomFn,
): IUnitMarketOffer[] {
  const day = campaign.currentDate.toISOString().slice(0, 10);
  const expirationDate = getEndOfMonth(campaign.currentDate);
  const offers: IUnitMarketOffer[] = [];
  const sources = unitMarketSources(campaign);
  const mechsThenVehicles = (sellers: readonly IUnitMarketSource[]) => [
    ...sellers.map((one) => ({ ...one, isVehicle: false })),
    ...sellers.map((one) => ({
      ...one,
      rarity: one.vehicles,
      isVehicle: true,
    })),
  ];
  // Counts every unit rolled, a dropped design too.
  let rolled = 0;
  // Vehicles roll after every 'Mech, so they change no 'Mech offer, and the
  // black market rolls after everything else, so it changes no other offer.
  for (const {
    marketType,
    rarity,
    priceModifier,
    faction,
    standing = 0,
    isVehicle,
  } of [
    ...mechsThenVehicles(sources),
    ...mechsThenVehicles(
      campaign.campaignType === CampaignType.CLAN ? [] : [BLACK_MARKET],
    ),
  ]) {
    const draw = designDraw(campaign, isVehicle, faction, random);
    if (!draw) continue;
    const count = calculateItemCount(
      rarity,
      random,
      (campaign.options.unitMarketRarityModifier ?? 0) + standing,
    );
    // A roll of one counts as none (AtBMonthlyUnitMarket.java:390).
    if (count <= 1) continue;
    for (let i = 0; i < count; i++) {
      const drawn = draw();
      // Rolled for a dropped design too, so later offers keep their dice.
      const quality = getMarketTypeQuality(marketType, random);
      const pricePercent = calculatePricePercent(random, priceModifier);
      const rollKey = `${day}-${rolled++}`;
      if (!drawn) continue;
      const id = `umo-${campaign.id}-${day}-${offers.length}`;
      offers.push({
        id,
        // Rolled for every seller who does not hand over at once.
        ...(campaign.options.instantUnitMarketDelivery === false &&
        marketType !== UnitMarketType.EMPLOYER
          ? { transitDays: rollUnitTransitDays(campaign, id) }
          : {}),
        unitId: drawn.id,
        unitName: drawn.name,
        rarity,
        marketType,
        quality: offerQuality(campaign, rollKey, marketType, quality),
        pricePercent,
        baseCost: newOfferPrice(campaign, drawn),
        expirationDate,
      });
    }
  }
  return offers;
}

/** What an offer costs: the list shows it and the purchase charges it. */
export function unitOfferPrice(
  offer: Pick<IUnitMarketOffer, 'baseCost' | 'pricePercent'>,
): number {
  return Math.round((offer.baseCost * offer.pricePercent) / 100);
}

/**
 * What the buyer pays for an offer: nothing in a campaign that does not pay
 * for units (MekHQ e7adc2c6f ForceQuartermaster.java:703).
 */
export function unitOfferCharge(
  { options }: { readonly options: Pick<ICampaign['options'], 'payForUnits'> },
  offer: Pick<IUnitMarketOffer, 'baseCost' | 'pricePercent'>,
): number {
  return options.payForUnits === false ? 0 : unitOfferPrice(offer);
}

/**
 * What a black market seller takes and keeps from the buyer of `offerId`: on a
 * one or two of a d6 it cheats, and the buyer loses the price divided by that
 * die (UnitMarketPane.java:501-518). The die comes from the campaign's seed and
 * the offer, so it is the same whenever the offer is bought and is stored
 * nowhere before that.
 */
function swindleLoss(
  campaign: ICampaign,
  offerId: string,
  price: number,
): number | undefined {
  const random = createKeyedRandom(campaign, `unit-swindle:${offerId}`);
  const die = Math.floor(random() * 6) + 1;
  return die < 3 ? Math.round(price / die) : undefined;
}

/**
 * Buy an offered unit: pay, take the offer off the market and put the unit in
 * the root force with the quality it was offered in. The caller adds the unit
 * `unitId` to the roster in the same commit. A unit that takes days to arrive
 * goes to `unitDeliveries` instead and `arrivesOn` is set; no unit is added
 * yet. A black market seller may cheat:
 * then `swindled` is set, `cost` is what was lost and no unit is added. The
 * campaign must be able to pay the whole price either way. A campaign that
 * does not pay for units is charged nothing and gets no ledger entry.
 */
export function purchaseUnit(
  campaign: ICampaign,
  offerId: string,
  unitMarketOffers: readonly IUnitMarketOffer[],
  dayAdvanceInFlight = false,
): {
  success: boolean;
  reason?: string;
  campaign?: ICampaign;
  unitId?: string;
  cost?: number;
  swindled?: { readonly unitName: string };
  arrivesOn?: string;
} {
  const blocked = unitTradeRefusal(campaign, dayAdvanceInFlight);
  if (blocked) return { success: false, reason: blocked };
  // A stale caller cannot reintroduce an offer into the campaign's live pool.
  const offers =
    (campaign as ICampaignWithCommand).unitMarket ?? unitMarketOffers;
  const offer = offers.find((o) => o.id === offerId);
  const refusal = unitOfferRefusal(campaign, offer);
  if (refusal || !offer)
    return { success: false, reason: refusal ?? 'Offer not found' };

  const paying = campaign.options.payForUnits !== false;
  const price = unitOfferCharge(campaign, offer);
  const unitId = boughtUnitId(offer.id);
  // A free unit is not refused to a company in debt.
  const fundsRefusal = paying
    ? marketFundsRefusal(campaign, new Money(price))
    : undefined;
  if (fundsRefusal) return { success: false, reason: fundsRefusal };
  const lost =
    offer.marketType === UnitMarketType.BLACK_MARKET
      ? swindleLoss(campaign, offer.id, price)
      : undefined;
  const cost = lost ?? price;

  const rootForce = campaign.forces.get(campaign.rootForceId);
  if (!rootForce) return { success: false, reason: 'Root force not found' };
  const finances = !paying
    ? campaign.finances
    : {
        ...campaign.finances,
        ...recordTransaction(campaign.finances, {
          id: purchaseTransactionId(offer.id),
          type: TransactionType.UnitPurchase,
          amount: new Money(cost),
          date: campaign.currentDate,
          description:
            lost === undefined
              ? `Purchased ${offer.unitName}`
              : `Swindled: ${offer.unitName}, no unit delivered`,
        }),
      };
  const paid = {
    ...campaign,
    finances,
    unitMarket: offers.filter((one) => one.id !== offerId),
    updatedAt: new Date().toISOString(),
  } as ICampaignWithCommand;
  if (lost !== undefined)
    return {
      success: true,
      cost,
      swindled: { unitName: offer.unitName },
      campaign: paid,
    };
  const days = unitDeliveryDays(campaign, offer);
  if (days > 0) {
    const design = UNIT_MARKET_DESIGNS.find(({ id }) => id === offer.unitId);
    if (!design)
      return { success: false, reason: 'This unit is no longer for sale.' };
    const arrivesOn = unitArrivalDay(campaign.currentDate, days);
    const delivery = {
      unitId,
      unitRef: design.id,
      unitName: design.name,
      chassisVariant: design.variant,
      quality: offer.quality,
      arrivesOn,
    };
    return {
      success: true,
      unitId,
      cost,
      arrivesOn,
      campaign: {
        ...paid,
        unitDeliveries: [...(paid.unitDeliveries ?? []), delivery],
      } as ICampaignWithCommand,
    };
  }
  const nextForces = new Map(campaign.forces);
  nextForces.set(rootForce.id, {
    ...rootForce,
    unitIds: [...rootForce.unitIds, unitId],
    updatedAt: new Date().toISOString(),
  });

  return {
    success: true,
    unitId,
    cost,
    campaign: {
      ...paid,
      forces: nextForces,
      unitMaintenance: {
        ...campaign.unitMaintenance,
        [unitId]: {
          ...NEW_UNIT_MAINTENANCE,
          quality: offer.quality as PartQuality,
        },
      },
    } as ICampaignWithCommand,
  };
}
