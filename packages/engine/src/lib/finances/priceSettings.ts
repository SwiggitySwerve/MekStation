/**
 * The one rule for what a campaign's settings do to a price, and what they let
 * it buy. The narrowest group that has a value of its own decides, and its
 * value replaces the wider ones: a DropShip at 3 costs three times its list
 * price however All Units is set. The roots are MekHQ's settings
 * (e7adc2c6f CampaignOption.java:849-860, UnitMarketOffer.java:150-158).
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { withPartLimits } from '@/types/campaign/options/partLimits';
import {
  ALL_UNITS,
  priceCellId,
  priceGroup,
  priceGroupPath,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';

export type PriceOptions = Partial<
  Pick<
    ICampaignOptions,
    | 'clanPriceMultiplier'
    | 'mixedTechPriceMultiplier'
    | 'innerSphereUnitPriceMultiplier'
    | 'clanUnitPriceMultiplier'
    | 'mixedTechUnitPriceMultiplier'
    | 'innerSpherePartPriceMultiplier'
    | 'clanPartPriceMultiplier'
    | 'commonPartPriceMultiplier'
    | 'priceGroups'
  >
>;

/** Which option holds the multiplier of a root cell. */
export const ROOT_PRICE_OPTIONS = {
  units: {
    innerSphere: 'innerSphereUnitPriceMultiplier',
    clan: 'clanUnitPriceMultiplier',
    shared: 'mixedTechUnitPriceMultiplier',
  },
  equipment: {
    innerSphere: 'innerSpherePartPriceMultiplier',
    clan: 'clanPartPriceMultiplier',
    shared: 'commonPartPriceMultiplier',
  },
} as const satisfies Record<string, Record<PriceTech, keyof ICampaignOptions>>;

/**
 * What a campaign from before units and parts had their own numbers used: one
 * Clan number for both, and one for mixed units.
 */
function legacyMultiplier(
  options: PriceOptions,
  tree: 'units' | 'equipment',
  tech: PriceTech,
): number {
  if (tech === 'clan') return options.clanPriceMultiplier ?? 1;
  return tree === 'units' && tech === 'shared'
    ? (options.mixedTechPriceMultiplier ?? 1)
    : 1;
}

export interface ISettledValue<T> {
  readonly value: T;
  /** The group whose own value decided; a root when none was set below it. */
  readonly from: string;
}

/**
 * The multiplier the campaign states for this cell in the settings of today.
 * Undefined in an older save nobody has changed: where the game did not
 * multiply a price before, it then still does not.
 */
export function statedMultiplier(
  options: PriceOptions,
  groupId: string,
  tech: PriceTech,
): ISettledValue<number> | undefined {
  for (const { id, parent, tree } of priceGroupPath(groupId)) {
    const value = parent
      ? options.priceGroups?.[priceCellId(id, tech)]?.multiplier
      : options[ROOT_PRICE_OPTIONS[tree][tech]];
    if (value !== undefined) return { value, from: id };
  }
  return undefined;
}

/** What this cell's list price is multiplied by, and which group says so. */
export function groupMultiplier(
  options: PriceOptions,
  groupId: string,
  tech: PriceTech,
): ISettledValue<number> {
  const stated = statedMultiplier(options, groupId, tech);
  if (stated) return stated;
  const root = priceGroupPath(groupId).at(-1) ?? priceGroup(ALL_UNITS)!;
  return { value: legacyMultiplier(options, root.tree, tech), from: root.id };
}

/** Whether this cell may be bought at all, and which group says so. */
export function groupMayBuy(
  options: Partial<ICampaignOptions>,
  groupId: string,
  tech: PriceTech,
): ISettledValue<boolean> {
  const path = priceGroupPath(groupId);
  for (const { id, parent } of path) {
    const own = parent
      ? options.priceGroups?.[priceCellId(id, tech)]?.mayBuy
      : undefined;
    if (own !== undefined) return { value: own, from: id };
  }
  const { allowClanEquipment, allowInnerSpherePurchases } =
    withPartLimits(options);
  return {
    value:
      tech === 'clan'
        ? allowClanEquipment !== false
        : tech === 'innerSphere'
          ? allowInnerSpherePurchases !== false
          : true,
    from: path.at(-1)?.id ?? ALL_UNITS,
  };
}
