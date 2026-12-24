/**
 * The section Prices is the group price table, not a list of fields: what
 * counts as changed there, and what the filters leave of the table.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignOptionState } from '@/types/campaign/options/workingOptions';

import { ROOT_PRICE_OPTIONS } from '@/lib/finances/priceSettings';
import {
  PRICE_TECHS,
  type PriceGroupTree,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';

import { matchesSearch, type IOptionFilters } from './optionFilters';
import { priceGroupRows } from './PriceGroupRows';

export const PRICES_TITLE = 'Prices';

/** The six prices the table shows as the rows All Units and All Equipment. */
const ROOT_IDS: ReadonlySet<string> = new Set(
  Object.values(ROOT_PRICE_OPTIONS).flatMap((tree) =>
    PRICE_TECHS.map((tech) => tree[tech]),
  ),
);

export const isRootPrice = ({ id }: ICampaignOptionState): boolean =>
  ROOT_IDS.has(id);

/** How many cells of the narrower groups have a value of their own. */
export const changedPriceCells = ({ priceGroups }: ICampaignOptions): number =>
  Object.values(priceGroups ?? {}).filter(
    (cell) => cell.multiplier !== undefined || cell.mayBuy !== undefined,
  ).length;

export interface IPriceTableView {
  readonly search?: string;
  readonly tech?: PriceTech;
  readonly tree?: PriceGroupTree;
}

/**
 * What to show of the table, or undefined when the filters leave nothing of
 * it. A search for a group shows that group; a search that only matches the
 * words of the six main prices shows the whole table.
 */
export function priceTableView(
  fields: readonly ICampaignOptionState[],
  changed: number,
  { search, show, tech, kind }: IOptionFilters,
): IPriceTableView | undefined {
  if (show === 'changed' && changed === 0) return undefined;
  const view: IPriceTableView = {
    tech: tech === '' ? undefined : tech === 'mixed' ? 'shared' : tech,
    tree: kind === '' ? undefined : kind,
  };
  if (!search.trim()) return view;
  const trees = view.tree ? [view.tree] : (['units', 'equipment'] as const);
  const inGroups = trees.some(
    (tree) => priceGroupRows(tree, new Set(), search).length > 0,
  );
  if (inGroups) return { ...view, search };
  return fields.some(({ meta }) =>
    matchesSearch(search, `${meta.label} ${meta.description}`),
  )
    ? view
    : undefined;
}
