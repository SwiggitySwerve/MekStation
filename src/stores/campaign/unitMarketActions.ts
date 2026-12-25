/** Buying a unit from the market and selling one from the roster. */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';

import { fetchAssignedDesign } from '@/lib/campaign/fetchAssignedDesign';
import { boughtUnitId } from '@/lib/campaign/markets/offerLifecycle';
import { purchaseUnit } from '@/lib/campaign/markets/unitMarket';
import { UNIT_MARKET_DESIGNS } from '@/lib/campaign/markets/unitMarketDesigns';
import {
  sellUnitFromCampaign,
  unitSaleRefusal,
} from '@/lib/campaign/markets/unitSale';
import {
  unseatPilot,
  type ISeatRoster,
} from '@/lib/campaign/personnel/pilotSeats';
import {
  unitSaleValue,
  type IUnitSaleValue,
} from '@/lib/finances/unitSaleValue';
import { createEquipmentPriceLookup } from '@/lib/unit-cost/priceLookup';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { getEquipmentLoader } from '@/services/equipment/EquipmentLoaderService';
import { Money } from '@/types/campaign/Money';

import { campaignDayFor } from './campaignDayActivity';
import { ensureCampaignUnitMaxStates } from './campaignUnitMaxStates';
import { saveBeforeTrade } from './saveBeforeTrade';
import { useCampaignRosterStore } from './useCampaignRosterStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export type UnitTradeResult =
  /** `swindle` says that the money was paid and no unit came. */
  | { readonly applied: true; readonly swindle?: string }
  | { readonly applied: false; readonly reason: string };

export type UnitSaleQuote =
  | (IUnitSaleValue & {
      readonly kind: 'price';
      readonly newPrice: number;
      /** Parts nobody knows a price for; the sale pays nothing for them. */
      readonly unpriced: readonly string[];
    })
  | { readonly kind: 'refused'; readonly reason: string };

type ICampaignRoster = ISeatRoster<IRosterUnitProjection, ICampaignRosterEntry>;

export const refuse = (reason: string) => ({ applied: false, reason }) as const;

export function logUnitEvent(
  event: 'purchase' | 'sale' | 'wreck-paid' | 'wreck-kept',
  id: string,
  message: string,
  severity: 'info' | 'warning' = 'info',
): void {
  const store = getCampaignStore().getState();
  const campaign = store.campaign;
  if (!campaign) return;
  store.appendActivityLogEntry({
    id: `act-unit-${event}-${id}`,
    campaignId: campaign.id,
    category: 'acquisitions',
    timestamp: new Date().toISOString(),
    campaignDay: campaignDayFor(campaign),
    message,
    payload: { event: 'day-event', dayEventType: event, severity },
  });
}

/**
 * Buy an offered unit, paid once. It joins the roster and the root force at
 * once, or is listed as on the way until its arrival day.
 */
export async function buyUnit(offerId: string): Promise<UnitTradeResult> {
  const unsaved = await saveBeforeTrade();
  if (unsaved) return refuse(unsaved);
  const { campaign, dayAdvanceInFlight, commitRosterEnrollment } =
    getCampaignStore().getState();
  if (!campaign) return refuse('No campaign loaded');
  const offers = (campaign as ICampaignWithCommand).unitMarket ?? [];
  const offer = offers.find(({ id }) => id === offerId);
  const design = UNIT_MARKET_DESIGNS.find(({ id }) => id === offer?.unitId);
  const bought = purchaseUnit(campaign, offerId, offers, dayAdvanceInFlight);
  if (!bought.success || !bought.campaign || !design)
    return refuse(bought.reason ?? 'This unit is no longer for sale.');
  if (bought.swindled) {
    const { unitName } = bought.swindled;
    const paid = await getCampaignStore()
      .getState()
      .commitRosterChange(campaign, (roster) => roster, bought.campaign);
    if (!paid.committed)
      return refuse(paid.reason ?? 'The campaign could not be saved.');
    logUnitEvent(
      'purchase',
      offerId,
      `Swindled: ${unitName}, no unit delivered`,
      'warning',
    );
    return {
      applied: true,
      swindle: `Swindled. ${new Money(bought.cost!).format()} paid for ${unitName}, and no unit was delivered.`,
    };
  }
  if (bought.arrivesOn) {
    const ordered = await getCampaignStore()
      .getState()
      .commitRosterChange(campaign, (roster) => roster, bought.campaign);
    if (!ordered.committed)
      return refuse(ordered.reason ?? 'The campaign could not be saved.');
    logUnitEvent(
      'purchase',
      offerId,
      `Bought ${design.name}, arrives ${bought.arrivesOn}`,
    );
    return { applied: true };
  }
  const unitId = boughtUnitId(offerId);
  const result = await commitRosterEnrollment(
    campaign,
    {
      unitId,
      unitRef: design.id,
      unitSource: 'canonical',
      unitName: design.name,
      chassisVariant: design.variant,
      readiness: 'Ready',
    },
    bought.campaign,
  );
  if (!result.committed)
    return refuse(result.reason ?? 'The campaign could not be saved.');
  logUnitEvent('purchase', unitId, `Bought ${design.name}`);
  // The server now stores the unit, so its armor and structure can be read.
  await ensureCampaignUnitMaxStates(campaign.id);
  return { applied: true };
}

function saleRefusal(unit: IRosterUnitProjection): string | undefined {
  const { campaign, dayAdvanceInFlight, pendingBattleOutcomes } =
    getCampaignStore().getState();
  const roster = useCampaignRosterStore.getState();
  if (!campaign || roster.campaignId !== campaign.id)
    return 'No campaign loaded';
  return unitSaleRefusal(campaign, unit.unitId, {
    dayAdvanceInFlight,
    deployedUnitIds: roster.getActiveMission()?.deployedUnitIds ?? [],
    battlePending: pendingBattleOutcomes.length > 0,
  });
}

/** What a unit sells for today, from the design the campaign stores for it. */
export async function quoteUnitSale(unitId: string): Promise<UnitSaleQuote> {
  const no = (reason: string) => ({ kind: 'refused', reason }) as const;
  const unit = useCampaignRosterStore
    .getState()
    .units.find((one) => one.unitId === unitId);
  if (!unit) return no('This unit is not on the roster.');
  const refusal = saleRefusal(unit);
  if (refusal) return no(refusal);
  const id = getCampaignStore().getState().campaign!.id;
  const assigned = await fetchAssignedDesign(id, unit);
  if (assigned.kind !== 'bound')
    return no('The design of this unit could not be read.');
  const loader = getEquipmentLoader();
  if (!loader.getIsLoaded()) await loader.loadOfficialEquipment();
  if (!loader.getIsLoaded()) return no('The price list could not be read.');
  const cost = calculateUnitCost(
    assigned.design,
    createEquipmentPriceLookup([
      ...loader.getAllWeapons(),
      ...loader.getAllAmmunition(),
      ...loader.getAllElectronics(),
      ...loader.getAllMiscEquipment(),
    ]),
  );
  if (!cost) return no('This unit has no price, so it cannot be sold.');
  const { total, unpriced } = cost;
  const campaign = getCampaignStore().getState().campaign;
  if (campaign?.id !== id) return no('No campaign loaded');
  return {
    kind: 'price',
    newPrice: Math.round(total),
    unpriced,
    ...unitSaleValue(campaign, unitId, assigned.design, total),
  };
}

/** The roster without the unit; undefined when it is not on it. */
export function rosterWithoutUnit(
  roster: ICampaignRoster,
  unitId: string,
): ICampaignRoster | undefined {
  if (!roster.units.some((one) => one.unitId === unitId)) return undefined;
  let free = roster;
  for (const { pilotId, assignedUnitId } of roster.pilots)
    if (assignedUnitId === unitId) free = unseatPilot(free, pilotId);
  return {
    units: free.units.filter((one) => one.unitId !== unitId),
    pilots: free.pilots,
  };
}

/** Sell a unit at the quoted price. Its crew stay without a unit. */
export async function sellUnit(
  unitId: string,
  quotedPrice: number,
): Promise<UnitTradeResult> {
  const quote = await quoteUnitSale(unitId);
  if (quote.kind === 'refused') return refuse(quote.reason);
  if (quote.price !== quotedPrice)
    return refuse('The price has changed. Look at it again.');
  const unsaved = await saveBeforeTrade();
  if (unsaved) return refuse(unsaved);
  const { campaign, commitRosterChange } = getCampaignStore().getState();
  const unit = useCampaignRosterStore
    .getState()
    .units.find((one) => one.unitId === unitId);
  if (!campaign || !unit) return refuse('This unit is not on the roster.');
  const refusal = saleRefusal(unit);
  if (refusal) return refuse(refusal);
  const result = await commitRosterChange(
    campaign,
    (roster) => rosterWithoutUnit(roster, unitId),
    sellUnitFromCampaign(campaign, unit, quote.price),
  );
  if (!result.committed)
    return refuse(result.reason ?? 'The campaign could not be saved.');
  logUnitEvent('sale', unitId, `Sold ${unit.unitName}`);
  return { applied: true };
}
