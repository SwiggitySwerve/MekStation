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

import {
  unitPriceMultiplier,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { usedPriceShare } from '@/types/campaign/options/usedPrices';
import { NEW_UNIT_MAINTENANCE } from '@/types/campaign/quality/IUnitQuality';
import { type PartQuality } from '@/types/campaign/quality/PartQuality';
import {
  campaignUnitQuirks,
  saleQuirkModifiers,
} from '@/utils/gameplay/quirkModifiers';

import { wreckClaimRefusal } from '../contracts/battleLossCompensation';
import { isOpenRefitOrder } from '../refit/refitPipeline';
import { isBeyondRepair } from '../repair/beyondRepair';
import { unitTradeRefusal } from './offerLifecycle';
import { campaignWithoutUnit } from './unitDeparture';

export const SELL_UNITS_OFF =
  "Selling units is off in this campaign's options.";

export interface IUnitSaleValue {
  readonly price: number;
  readonly quality: PartQuality;
  readonly damaged: boolean;
  /** The quirk multipliers in the price, as the player reads them. */
  readonly quirks: readonly string[];
}

/** True when structure or a component of the unit still needs repair. */
export function isUnitDamagedForSale(
  campaign: ICampaign,
  unitId: string,
): boolean {
  const state = campaign.unitCombatStates?.[unitId];
  if (!state) return false;
  const whole = campaign.unitMaxStates?.[unitId]?.maxStructurePerLocation ?? {};
  return (
    !state.combatReady ||
    state.destroyedLocations.length > 0 ||
    state.destroyedComponents.length > 0 ||
    Object.entries(state.currentStructurePerLocation).some(
      ([location, points]) => points < (whole[location] ?? points),
    )
  );
}

/** What the unit sells for, given what its design costs new. */
export function unitSaleValue(
  campaign: ICampaign,
  unitId: string,
  design: IDesignTechnology & { readonly quirks?: readonly string[] },
  newPrice: number,
): IUnitSaleValue {
  const { options } = campaign;
  const { quality } =
    campaign.unitMaintenance?.[unitId] ?? NEW_UNIT_MAINTENANCE;
  const damaged = isUnitDamagedForSale(campaign, unitId);
  const quirks = saleQuirkModifiers(
    campaignUnitQuirks(options, design.quirks),
    campaign.currentDate.getUTCFullYear(),
  );
  const state = campaign.unitCombatStates?.[unitId];
  // Undefined in an older save, which pays the damaged price for a wreck.
  const unrepairable =
    state && isBeyondRepair(state, campaign.unitMaxStates?.[unitId])
      ? options.unrepairablePartsValueMultiplier
      : undefined;
  const condition =
    unrepairable ??
    (damaged ? (options.damagedEquipmentMultiplier ?? 0.33) : 1);
  return {
    quality,
    damaged,
    quirks: quirks.map(({ label }) => label),
    price: Math.round(
      newPrice *
        unitPriceMultiplier(options, design) *
        usedPriceShare(options, quality) *
        condition *
        quirks.reduce((product, { multiplier }) => product * multiplier, 1),
    ),
  };
}

export function unitSaleRefusal(
  campaign: ICampaign,
  unitId: string,
  live: {
    readonly dayAdvanceInFlight: boolean;
    readonly deployedUnitIds: readonly string[];
    readonly battlePending: boolean;
  },
): string | undefined {
  const blocked = unitTradeRefusal(campaign, live.dayAdvanceInFlight);
  if (blocked) return blocked;
  if (campaign.options.sellUnits === false) return SELL_UNITS_OFF;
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
        id: `tx-sale-${unitId}`,
        type: TransactionType.Income,
        amount: new Money(price),
        date: campaign.currentDate,
        description: `Sold ${unitName}`,
      }),
    },
  };
}
