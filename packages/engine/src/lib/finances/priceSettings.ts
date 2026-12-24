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
 * A root's multiplier. A campaign from before units and parts had their own
 * numbers used one Clan number for both, and one for mixed units.
 */
function rootMultiplier(
  options: PriceOptions,
  tree: 'units' | 'equipment',
  tech: PriceTech,
): number {
  const own = options[ROOT_PRICE_OPTIONS[tree][tech]];
  if (own !== undefined) return own;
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

/** What this cell's list price is multiplied by, and which group says so. */
export function groupMultiplier(
  options: PriceOptions,
  groupId: string,
  tech: PriceTech,
): ISettledValue<number> {
  const path = priceGroupPath(groupId);
  for (const { id, parent } of path) {
    const own = parent
      ? options.priceGroups?.[priceCellId(id, tech)]?.multiplier
      : undefined;
    if (own !== undefined) return { value: own, from: id };
  }
  const root = path.at(-1) ?? priceGroup(ALL_UNITS)!;
  return { value: rootMultiplier(options, root.tree, tech), from: root.id };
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
