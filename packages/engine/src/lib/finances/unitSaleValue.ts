/**
 * What an owned unit sells for, asked by the sale and by maintenance priced on
 * sale value. The rule is described in play's markets/unitSale.ts.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { usedPriceShare } from '@/types/campaign/options/usedPrices';
import { NEW_UNIT_MAINTENANCE } from '@/types/campaign/quality/IUnitQuality';
import { type PartQuality } from '@/types/campaign/quality/PartQuality';
import {
  campaignUnitQuirks,
  saleQuirkModifiers,
} from '@/utils/gameplay/quirkModifiers/campaignQuirks';

import { isBeyondRepair } from './beyondRepair';
import { unitPriceMultiplier, type IDesignTechnology } from './equipmentPrice';

export interface IUnitSaleValue {
  readonly price: number;
  readonly quality: PartQuality;
  readonly damaged: boolean;
  /** The quirk multipliers in the price, as the player reads them. */
  readonly quirks: readonly string[];
}

/** A sale price with what the player reads beside it. */
export interface IUnitSaleQuote extends IUnitSaleValue {
  readonly newPrice: number;
  /** Parts nobody knows a price for; the sale pays nothing for them. */
  readonly unpriced: readonly string[];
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
