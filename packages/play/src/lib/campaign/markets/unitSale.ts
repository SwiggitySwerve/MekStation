/**
 * Selling a unit: what it brings in and when it cannot be sold.
 *
 * MekHQ e7adc2c6f sells a unit for the value of its parts, each multiplied by
 * its technology, its quality and, when broken, the damaged price (Part.java:
 * 337-367). A campaign here keeps one quality and one damage record per unit, so
 * the unit takes each multiplier once. Lost armor and ammunition alone do not
 * make a unit damaged, as they do not in MekHQ. A unit nobody can repair takes
 * the unrepairable price in place of the damaged one (Part.java:361-365).
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { recordTransaction } from '@/lib/finances/FinanceService';
import {
  unitSaleValue,
  type IUnitSaleQuote,
} from '@/lib/finances/unitSaleValue';
import { calculateUnitCost } from '@/lib/unit-cost/unitCost';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';

import { wreckClaimRefusal } from '../contracts/battleLossCompensation';
import { isOpenRefitOrder } from '../refit/refitPipeline';
import { unitTradeRefusal } from './offerLifecycle';
import { campaignWithoutUnit } from './unitDeparture';

/** The sale's row in the ledger; a unit is sold once. */
export const unitSaleId = (unitId: string): string => `tx-sale-${unitId}`;

export const SELL_UNITS_OFF =
  "Selling units is off in this campaign's options.";

interface ILiveState {
  readonly dayAdvanceInFlight: boolean;
  readonly deployedUnitIds: readonly string[];
  readonly battlePending: boolean;
}

export function unitSaleRefusal(
  campaign: ICampaign,
  unitId: string,
  live: ILiveState,
): string | undefined {
  return unitLeaveRefusal(campaign, unitId, live, true);
}

/** Why a unit cannot leave the company now, sold or handed over. */
export function unitLeaveRefusal(
  campaign: ICampaign,
  unitId: string,
  live: ILiveState,
  /** A sale also needs the campaign's selling option on. */
  sale = false,
): string | undefined {
  const blocked = unitTradeRefusal(campaign, live.dayAdvanceInFlight);
  if (blocked) return blocked;
  if (sale && campaign.options.sellUnits === false) return SELL_UNITS_OFF;
  if (live.deployedUnitIds.includes(unitId))
    return 'This unit is on a mission.';
  if (live.battlePending) return 'Advance the day to settle the last battle.';
  if (
    (campaign.refitOrders ?? []).some(
      (order) => order.unitId === unitId && isOpenRefitOrder(order),
    )
  )
    return 'Cancel the refit of this unit first.';
  return wreckClaimRefusal(campaign, unitId);
}

/** What a unit of this design sells for today; undefined for a kind without a price. */
export function unitSaleQuote(
  campaign: ICampaign,
  unitId: string,
  design: Parameters<typeof unitSaleValue>[2] &
    Parameters<typeof calculateUnitCost>[0],
  priceOf: Parameters<typeof calculateUnitCost>[1],
): IUnitSaleQuote | undefined {
  const cost = calculateUnitCost(design, priceOf);
  return (
    cost && {
      newPrice: Math.round(cost.total),
      unpriced: cost.unpriced,
      ...unitSaleValue(campaign, unitId, design, cost.total),
    }
  );
}

/** The campaign after the sale: paid once, with nothing of the unit left. */
export function sellUnitFromCampaign(
  campaign: ICampaign,
  unit: { readonly unitId: string; readonly unitName: string },
  price: number,
): ReturnType<typeof campaignWithoutUnit> {
  const { unitId, unitName } = unit;
  return {
    ...campaignWithoutUnit(campaign, unitId),
    finances: {
      ...campaign.finances,
      ...recordTransaction(campaign.finances, {
        id: unitSaleId(unitId),
        type: TransactionType.Income,
        amount: new Money(price),
        date: campaign.currentDate,
        description: `Sold ${unitName}`,
      }),
    },
  };
}
