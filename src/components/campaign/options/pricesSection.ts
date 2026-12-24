/**
 * The section Prices is the group price table, not a list of fields: what
 * counts as changed there, and what the filters leave of the table.
 */
import type { ICampaignOptions } from '@/types/campaign/CampaignOptions';
import type { ICampaignOptionState } from '@/types/campaign/options/workingOptions';

import { ROOT_PRICE_OPTIONS } from '@/lib/finances/priceSettings';
import {
  ALL_EQUIPMENT,
  ALL_UNITS,
  PRICE_TECHS,
  type PriceGroupTree,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';
import {
  getQualityLetter,
  PartQuality,
} from '@/types/campaign/quality/PartQuality';

import { matchesSearch, type IOptionFilters } from './optionFilters';
import { priceGroupRows } from './PriceGroupRows';

export const PRICES_TITLE = 'Prices';

/**
 * A setting with the quality letters in its words turned around when the
 * campaign shows them so ("Used Price, Quality A" reads "... F"). Its id and
 * value stay with the same quality.
 */
export function withShownQuality(
  field: ICampaignOptionState,
  reversed?: boolean,
): ICampaignOptionState {
  if (!reversed) return field;
  const turn = (text: string): string =>
    text.replace(
      /\b([Qq]uality) ([A-F])\b/g,
      (_, word: string, letter: PartQuality) =>
        `${word} ${getQualityLetter(letter, true)}`,
    );
  const { label, description } = field.meta;
  return {
    ...field,
    meta: {
      ...field.meta,
      label: turn(label),
      description: turn(description),
    },
  };
}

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
  /** Only these groups and the rows above them. */
  readonly only?: ReadonlySet<string>;
}

const ROOT_GROUPS: ReadonlySet<string> = new Set([ALL_UNITS, ALL_EQUIPMENT]);

/** The groups, roots included, with a value of their own in these columns. */
function changedGroups(
  fields: readonly ICampaignOptionState[],
  { priceGroups }: ICampaignOptions,
  tech?: PriceTech,
): ReadonlySet<string> {
  const techs = tech ? [tech] : PRICE_TECHS;
  const found = new Set<string>();
  for (const [cellId, cell] of Object.entries(priceGroups ?? {})) {
    const [group = '', column] = cellId.split('|');
    if (cell.multiplier === undefined && cell.mayBuy === undefined) continue;
    if (techs.some((one) => one === column)) found.add(group);
  }
  const changed = new Set(
    fields.filter((field) => !field.isDefault).map((field) => field.id),
  );
  for (const [tree, root] of [
    ['units', ALL_UNITS],
    ['equipment', ALL_EQUIPMENT],
  ] as const)
    if (techs.some((one) => changed.has(ROOT_PRICE_OPTIONS[tree][one])))
      found.add(root);
  return found;
}

/**
 * What to show of the table, or undefined when the filters leave nothing of
 * it. "Changed From Default" keeps the groups with a value of their own. A
 * search for a group shows that group; a search that only matches the words of
 * the settings in Prices shows the two root rows.
 */
export function priceTableView(
  fields: readonly ICampaignOptionState[],
  options: ICampaignOptions,
  { search, show, tech, kind }: IOptionFilters,
): IPriceTableView | undefined {
  const column = tech === '' ? undefined : tech === 'mixed' ? 'shared' : tech;
  const only =
    show === 'changed' ? changedGroups(fields, options, column) : undefined;
  const view: IPriceTableView = {
    tech: column,
    tree: kind === '' ? undefined : kind,
    only,
  };
  const trees = view.tree ? [view.tree] : (['units', 'equipment'] as const);
  const rows = (text: string): boolean =>
    trees.some(
      (tree) => priceGroupRows(tree, new Set(), text, only).length > 0,
    );
  if (!search.trim()) return !only || rows('') ? view : undefined;
  if (rows(search)) return { ...view, search };
  return fields.some(
    (field) =>
      (!only || !field.isDefault) &&
      matchesSearch(search, `${field.meta.label} ${field.meta.description}`),
  )
    ? { ...view, only: ROOT_GROUPS }
    : undefined;
}
