/**
 * What the campaign's settings multiply a price by, for one part or a whole
 * unit. `priceSettings.ts` holds the rule and `priceGroups.ts` the groups.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  unitPriceGroup,
  type IGroupedDesign,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';
import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

import { ratedEngine } from '../unit-cost/ratedEngine';
import { partPriceGroup } from './partPriceGroup';
import { groupMultiplier, type PriceOptions } from './priceSettings';

/** The two fields a unit file or saved design states its technology in. */
export interface IDesignTechnology {
  readonly techBase?: unknown;
  readonly techBaseMode?: unknown;
}

const says = (value: unknown, word: string): boolean =>
  typeof value === 'string' && value.toLowerCase().includes(word);

const isMixed = (unit: IDesignTechnology): boolean =>
  says(unit.techBase, 'mixed') || says(unit.techBaseMode, 'mixed');

/** The technology a unit is priced as. */
export function unitPriceTech(unit: IDesignTechnology): PriceTech {
  if (isMixed(unit)) return 'shared';
  return says(unit.techBase, 'clan') ? 'clan' : 'innerSphere';
}

/**
 * The technology a part is priced as. The equipment catalog says it for the
 * parts it knows. Any other supply (armor, an engine, structure) follows the
 * unit it is for, and is common to both sides on a mixed one or in stores.
 */
export function partPriceTech(
  partName: string,
  unit: IDesignTechnology = {},
): PriceTech {
  const engine = ratedEngine(partName);
  const techBase =
    getEquipmentEntry(partName)?.techBase ??
    (engine && (engine.clan ? 'CLAN' : 'INNER_SPHERE')) ??
    (isMixed(unit) ? undefined : unit.techBase);
  if (says(techBase, 'clan')) return 'clan';
  return says(techBase, 'inner') ? 'innerSphere' : 'shared';
}

/** What the campaign's settings multiply the price of a whole unit by. */
export function unitPriceMultiplier(
  options: PriceOptions,
  unit: IDesignTechnology & IGroupedDesign,
): number {
  return groupMultiplier(options, unitPriceGroup(unit), unitPriceTech(unit))
    .value;
}

/**
 * What the campaign's settings multiply the price of one part by. A campaign
 * can also charge more for every part of a mixed technology unit, which is
 * ours: MekHQ has no such number.
 */
export function partPriceMultiplier(
  options: PriceOptions &
    Partial<Pick<ICampaignOptions, 'mixedTechPartPriceMultiplier'>>,
  partName: string,
  unit: IDesignTechnology = {},
): number {
  const forMixedUnit =
    options.mixedTechPartPriceMultiplier ??
    options.mixedTechPriceMultiplier ??
    1;
  return (
    groupMultiplier(
      options,
      partPriceGroup(partName),
      partPriceTech(partName, unit),
    ).value * (isMixed(unit) ? forMixedUnit : 1)
  );
}
