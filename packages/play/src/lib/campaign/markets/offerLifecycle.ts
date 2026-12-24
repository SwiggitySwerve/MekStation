/** Local offer eligibility and compatible recovery. Authority stays on the host. */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type {
  IPersonnelMarketOffer,
  IUnitMarketOffer,
} from '@/types/campaign/markets/marketTypes';
import type { Money } from '@/types/campaign/Money';

import { unitPriceTech } from '@/lib/finances/equipmentPrice';
import { groupMayBuy } from '@/lib/finances/priceSettings';
import {
  priceGroup,
  unitPriceGroup,
} from '@/types/campaign/options/priceGroups';
import { itemAt } from '@/utils/indexed';

import { removeExpiredOffers } from './personnelMarket';
import { UNIT_MARKET_DESIGNS } from './unitMarketDesigns';

const COOP_MARKET_REFUSAL =
  'Use the co-op proposal controls for market changes.';

/** Why a co-op guest cannot buy or sell a unit. */
export const COOP_GUEST_TRADE_REFUSAL =
  'Only the host buys and sells units. You can look at the offers.';

/**
 * Why a unit cannot be bought or sold right now. Solo and the co-op host trade
 * with their own campaign save; a co-op guest never does.
 */
export function unitTradeRefusal(
  campaign: Pick<ICampaign, 'coopSession'>,
  dayAdvanceInFlight = false,
): string | undefined {
  if (campaign.coopSession?.mode === 'guest') return COOP_GUEST_TRADE_REFUSAL;
  return localMarketRefusal({}, dayAdvanceInFlight);
}

/** Used by local actions and seeding; never by authoritative co-op proposals. */
export function localMarketRefusal(
  campaign: Pick<ICampaign, 'coopSession'>,
  dayAdvanceInFlight = false,
): string | undefined {
  if (campaign.coopSession) return COOP_MARKET_REFUSAL;
  if (dayAdvanceInFlight)
    return 'Wait for the campaign clock to finish advancing.';
  return undefined;
}

/** A co-op guest reads the host's offers and cannot act on them. */
export const COOP_GUEST_MARKET_REFUSAL =
  'Only the host hires pilots and accepts contracts. You can look at the offers.';

/**
 * Why Hire, Accept and Decline are unavailable. The co-op host's Hire and
 * Accept go to the campaign host as `HireOffer` / `AcceptContract`, and its
 * Decline is a save of its own, like a unit trade. A guest only looks on.
 */
export function coopMarketActionRefusal(
  campaign: Pick<ICampaign, 'coopSession'>,
  dayAdvanceInFlight = false,
): string | undefined {
  if (campaign.coopSession?.mode === 'guest') return COOP_GUEST_MARKET_REFUSAL;
  return localMarketRefusal({}, dayAdvanceInFlight);
}

export function hiredPilotId(offerId: string): string {
  return `hired-${offerId}`;
}
export function hireTransactionId(offerId: string): string {
  return `tx-hire-${offerId}`;
}
/** The roster id of the unit an offer becomes; `offer.unitId` is its design. */
export function boughtUnitId(offerId: string): string {
  return `bought-${offerId}`;
}
export function purchaseTransactionId(offerId: string): string {
  return `tx-purchase-${offerId}`;
}

/**
 * What hiring `offer` costs, asked when the person is hired: nothing when the
 * campaign does not pay for hiring (MekHQ e7adc2c CampaignOption.java:811,
 * ForceHumanResources.java:2560). Unset, as in older saves, means it pays.
 */
export function hiringPrice(
  options: Pick<ICampaignOptions, 'payForRecruitment'> | undefined,
  offer: { readonly hireCost: number },
): number {
  return options?.payForRecruitment === false ? 0 : offer.hireCost;
}

/** Why `cost` cannot be paid. A cost of nothing is never refused. */
export function marketFundsRefusal(
  campaign: ICampaign,
  cost: Money,
): string | undefined {
  if (!Number.isFinite(cost.amount) || cost.isNegative())
    return 'Invalid offer cost';
  return !cost.isZero() && campaign.finances.balance.compareTo(cost) < 0
    ? 'Insufficient funds'
    : undefined;
}

function contractExpired(endDate: string | undefined, date: Date): boolean {
  return (
    !!endDate && endDate.slice(0, 10) < itemAt(date.toISOString().split('T'), 0)
  );
}

function unitOfferExpired(offer: IUnitMarketOffer, date: Date): boolean {
  return offer.expirationDate < itemAt(date.toISOString().split('T'), 0);
}

const TECH_NAMES = {
  innerSphere: 'Inner Sphere',
  clan: 'Clan',
  shared: 'Mixed Technology',
} as const;

/** Names the group that forbids buying the offered design, if one does. */
function unitGroupRefusal(
  campaign: ICampaign,
  offer: IUnitMarketOffer,
): string | undefined {
  const design = UNIT_MARKET_DESIGNS.find(({ id }) => id === offer.unitId);
  if (!design) return undefined;
  const tech = unitPriceTech(design);
  const { value, from } = groupMayBuy(
    campaign.options,
    unitPriceGroup(design),
    tech,
  );
  return value
    ? undefined
    : `This campaign does not allow buying from the group ${priceGroup(from)?.label} (${TECH_NAMES[tech]}).`;
}

export function unitOfferRefusal(
  campaign: ICampaign,
  offer: IUnitMarketOffer | undefined,
): string | undefined {
  if (!offer) return 'Offer not found';
  if (isUnitOfferConsumed(campaign, offer)) return 'Offer already consumed';
  if (unitOfferExpired(offer, campaign.currentDate)) return 'Offer expired';
  return unitGroupRefusal(campaign, offer);
}

interface IBoundPersonnelRoster {
  readonly campaignId: string | null;
  readonly pilots: readonly { readonly pilotId: string }[];
}

function isPersonnelOfferConsumed(
  campaign: ICampaign,
  offerId: string,
  roster?: IBoundPersonnelRoster,
): boolean {
  return (
    campaign.finances.transactions.some(
      (tx) => tx.id === hireTransactionId(offerId),
    ) ||
    (roster?.campaignId === campaign.id &&
      roster.pilots.some((pilot) => pilot.pilotId === hiredPilotId(offerId)))
  );
}

function isUnitOfferConsumed(
  campaign: ICampaignWithCommand,
  offer: IUnitMarketOffer,
): boolean {
  return (
    !!campaign.unitDeliveries?.some(
      ({ unitId }) => unitId === boughtUnitId(offer.id),
    ) ||
    campaign.finances.transactions.some(
      (tx) => tx.id === purchaseTransactionId(offer.id),
    ) ||
    Array.from(campaign.forces.values()).some((force) =>
      force.unitIds.includes(boughtUnitId(offer.id)),
    )
  );
}

export function personnelOfferRefusal(
  campaign: ICampaign,
  offer: IPersonnelMarketOffer | undefined,
  roster?: IBoundPersonnelRoster,
): string | undefined {
  if (!offer) return 'Offer not found';
  if (isPersonnelOfferConsumed(campaign, offer.id, roster))
    return 'Offer already consumed';
  if (
    !removeExpiredOffers(
      [offer],
      itemAt(campaign.currentDate.toISOString().split('T'), 0),
    ).length
  )
    return 'Offer expired';
  return undefined;
}

export function contractOfferRefusal(
  campaign: ICampaignWithCommand,
  offerId: string,
): string | undefined {
  if (campaign.missions.has(offerId)) return 'Contract already accepted';
  const market = campaign.contractMarket;
  const offer = market?.offers.find((one) => one.id === offerId);
  if (!offer) return 'Contract offer not found';
  if (market?.declinedOfferIds.includes(offerId))
    return 'Offer already declined';
  // Contracts have mission dates, not a separate offer deadline. Monthly
  // refresh owns market-cycle expiry; a finished contract cannot be signed.
  if (contractExpired(offer.endDate, campaign.currentDate))
    return 'Offer expired';
  return undefined;
}

/** Keep identity when unchanged so disabled processors remain genuine no-ops. */
function sameEntries<T>(before: readonly T[], after: readonly T[]): boolean {
  return (
    before.length === after.length &&
    before.every((entry, i) => entry === after[i])
  );
}

/**
 * Prune existing evidence only. Never create payments or enrollment. Personnel
 * enrollment in the separate bound roster is checked again at the action.
 * Co-op saved source/private payload reconciliation belongs to K14b.
 */
export function normalizeMarketOffers<T extends ICampaign>(
  campaign: T,
  date = campaign.currentDate,
): T {
  if (campaign.coopSession) return campaign;
  const extended: ICampaignWithCommand = campaign;
  const dateKey = itemAt(date.toISOString().split('T'), 0);
  let next = campaign;
  const market = extended.contractMarket;
  if (market) {
    const offers = market.offers.filter(
      (offer) =>
        !campaign.missions.has(offer.id) &&
        !contractExpired(offer.endDate, date),
    );
    const retained = new Set(offers.map((offer) => offer.id));
    // Keep the decline for every retained offer; pruning a marker alone would
    // silently resurrect that offer. Duplicated/obsolete markers carry no fact.
    const declinedOfferIds = [...new Set(market.declinedOfferIds)].filter(
      (id) => retained.has(id),
    );
    if (
      !sameEntries(market.offers, offers) ||
      !sameEntries(market.declinedOfferIds, declinedOfferIds)
    ) {
      next = {
        ...next,
        contractMarket: { ...market, offers, declinedOfferIds },
      };
    }
  }
  if (extended.personnelMarket) {
    const offers = removeExpiredOffers(
      extended.personnelMarket,
      dateKey,
    ).filter((offer) => !isPersonnelOfferConsumed(campaign, offer.id));
    if (!sameEntries(extended.personnelMarket, offers))
      next = { ...next, personnelMarket: offers };
  }
  if (extended.unitMarket) {
    const offers = extended.unitMarket.filter(
      (offer) =>
        !unitOfferExpired(offer, date) && !isUnitOfferConsumed(campaign, offer),
    );
    if (!sameEntries(extended.unitMarket, offers))
      next = { ...next, unitMarket: offers };
  }
  return next;
}
