/** Which rows of the group price table show, and what their columns are. */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';

import {
  PRICE_GROUPS,
  PRICE_TECHS,
  priceGroupPath,
  type IPriceGroup,
  type PriceGroupTree,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';

export const PRICE_TECH_LABELS: Readonly<
  Record<PriceGroupTree, Readonly<Record<PriceTech, string>>>
> = {
  units: { innerSphere: 'Inner Sphere', clan: 'Clan', shared: 'Mixed' },
  equipment: { innerSphere: 'Inner Sphere', clan: 'Clan', shared: 'Common' },
};

export interface IPriceGroupRow {
  readonly group: IPriceGroup;
  /** 0 for a root. */
  readonly depth: number;
  readonly hasNarrower: boolean;
  readonly isOpen: boolean;
}

const hasNarrower = (id: string): boolean =>
  PRICE_GROUPS.some((one) => one.parent === id);

/**
 * A tree's rows in order. Without a search or a set of wanted groups, a row
 * shows when every wider row is open. Otherwise the wanted groups show (all of
 * them without a set), of those the ones whose own or a wider row's label holds
 * the search text, with every row above them, all of them open.
 */
export function priceGroupRows(
  tree: PriceGroupTree,
  open: ReadonlySet<string>,
  search = '',
  only?: ReadonlySet<string>,
): readonly IPriceGroupRow[] {
  const groups = PRICE_GROUPS.filter((one) => one.tree === tree);
  const wanted = search.trim().toLowerCase();
  const filtered = wanted !== '' || only !== undefined;
  const found = new Set<string>();
  if (filtered)
    for (const { id } of groups) {
      if (only && !only.has(id)) continue;
      const path = priceGroupPath(id);
      if (path.some((one) => one.label.toLowerCase().includes(wanted)))
        path.forEach((one) => found.add(one.id));
    }
  return groups
    .filter((group) =>
      filtered
        ? found.has(group.id)
        : priceGroupPath(group.id)
            .slice(1)
            .every((wider) => open.has(wider.id)),
    )
    .map((group) => ({
      group,
      depth: priceGroupPath(group.id).length - 1,
      hasNarrower: hasNarrower(group.id),
      isOpen: filtered || open.has(group.id),
    }));
}

/** How many cells of the narrower groups have a value of their own. */
export function changedInside(
  options: ICampaignOptions,
  groupId: string,
  techs: readonly PriceTech[] = PRICE_TECHS,
): number {
  return Object.entries(options.priceGroups ?? {}).filter(([cellId, cell]) => {
    const [group = '', tech = ''] = cellId.split('|');
    return (
      (cell.multiplier !== undefined || cell.mayBuy !== undefined) &&
      (techs as readonly string[]).includes(tech) &&
      priceGroupPath(group)
        .slice(1)
        .some((wider) => wider.id === groupId)
    );
  }).length;
}
