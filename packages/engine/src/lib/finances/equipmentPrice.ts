import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import { getEquipmentEntry } from '@/utils/construction/equipmentBV/resolution';

/** The two fields a unit file or saved design states its technology in. */
export interface IDesignTechnology {
  readonly techBase?: unknown;
  readonly techBaseMode?: unknown;
}

const says = (value: unknown, word: string): boolean =>
  typeof value === 'string' && value.toLowerCase().includes(word);

/**
 * What the campaign's price settings multiply the price of one part by.
 *
 * A part the equipment catalog knows is Clan when the catalog says so. Any
 * other supply (armor, structure, an engine, a bin's ammunition) follows the
 * unit it is for. Every part of a mixed technology unit also takes the mixed
 * price, so a Clan laser on one takes both.
 */
export function equipmentPriceMultiplier(
  options: Pick<
    ICampaignOptions,
    'clanPriceMultiplier' | 'mixedTechPriceMultiplier'
  >,
  partName: string,
  unit: IDesignTechnology,
): number {
  const mixed =
    says(unit.techBase, 'mixed') || says(unit.techBaseMode, 'mixed');
  const clan = says(
    getEquipmentEntry(partName)?.techBase ?? (mixed ? '' : unit.techBase),
    'clan',
  );
  return (
    (clan ? options.clanPriceMultiplier : 1) *
    (mixed ? options.mixedTechPriceMultiplier : 1)
  );
}
