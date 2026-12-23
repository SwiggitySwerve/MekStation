/**
 * Selling a unit: what it brings in, when it cannot be sold, and everything in
 * the campaign that leaves with it.
 *
 * MekHQ e7adc2c6f sells a unit for the value of its parts, each multiplied by
 * its technology, its quality and, when broken, the damaged price (Part.java:
 * 337-367). A campaign here keeps one quality and one damage record per unit, so
 * the unit takes each multiplier once. Lost armor and ammunition alone do not
 * make a unit damaged, as they do not in MekHQ.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  equipmentPriceMultiplier,
  type IDesignTechnology,
} from '@/lib/finances/equipmentPrice';
import { recordTransaction } from '@/lib/finances/FinanceService';
import { TransactionType } from '@/types/campaign/enums/TransactionType';
import { Money } from '@/types/campaign/Money';
import { NEW_UNIT_MAINTENANCE } from '@/types/campaign/quality/IUnitQuality';
import { PartQuality } from '@/types/campaign/quality/PartQuality';
import {
  campaignUnitQuirks,
  saleQuirkModifiers,
} from '@/utils/gameplay/quirkModifiers';

import { isOpenRefitOrder } from '../refit/refitPipeline';
import { localMarketRefusal } from './offerLifecycle';

/**
 * MekHQ's used part prices by quality are 0.1, 0.2, 0.3, 0.5, 0.7 and 0.9.
 * The campaign's used price is the one for standard quality (D); the others
 * keep their distance from it.
 */
const QUALITY_PRICE: Readonly<Record<PartQuality, number>> = {
  [PartQuality.A]: 0.2,
  [PartQuality.B]: 0.4,
  [PartQuality.C]: 0.6,
  [PartQuality.D]: 1,
  [PartQuality.E]: 1.4,
  [PartQuality.F]: 1.8,
};

/** The part of its new price that something of this quality sells for. */
export const usedPriceShare = (
  options: Pick<ICampaignOptions, 'usedEquipmentMultiplier'>,
  quality: PartQuality,
): number => (options.usedEquipmentMultiplier ?? 0.5) * QUALITY_PRICE[quality];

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
  return {
    quality,
    damaged,
    quirks: quirks.map(({ label }) => label),
    price: Math.round(
      newPrice *
        equipmentPriceMultiplier(options, '', design) *
        usedPriceShare(options, quality) *
        (damaged ? (options.damagedEquipmentMultiplier ?? 0.33) : 1) *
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
  const blocked = localMarketRefusal(campaign, live.dayAdvanceInFlight);
  if (blocked) return blocked;
  if (live.deployedUnitIds.includes(unitId))
    return 'This unit is on a mission.';
  if (live.battlePending) return 'Advance the day to settle the last battle.';
  if (
    (campaign.refitOrders ?? []).some(
      (order) => order.unitId === unitId && isOpenRefitOrder(order),
    )
  )
    return 'Cancel the refit of this unit first.';
  return undefined;
}

function without<T>(
  record: Readonly<Record<string, T>> | undefined,
  unitId: string,
): Record<string, T> | undefined {
  if (!record) return undefined;
  const { [unitId]: _sold, ...rest } = record;
  return rest;
}

/** The campaign after the sale: paid once, with nothing of the unit left. */
export function sellUnitFromCampaign(
  campaign: ICampaign,
  unit: { readonly unitId: string; readonly unitName: string },
  price: number,
): Partial<ICampaign> {
  const { unitId, unitName } = unit;
  const now = new Date().toISOString();
  return {
    forces: new Map(
      Array.from(campaign.forces, ([id, force]) => [
        id,
        force.unitIds.includes(unitId)
          ? {
              ...force,
              unitIds: force.unitIds.filter((one) => one !== unitId),
              updatedAt: now,
            }
          : force,
      ]),
    ),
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
    unitCombatStates: without(campaign.unitCombatStates, unitId) ?? {},
    unitMaxStates: without(campaign.unitMaxStates, unitId),
    unitMaintenance: without(campaign.unitMaintenance, unitId),
    unitConfigurations: without(campaign.unitConfigurations, unitId),
    repairQueue: campaign.repairQueue?.filter(
      (ticket) => ticket.unitId !== unitId,
    ),
  };
}
