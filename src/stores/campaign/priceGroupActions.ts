import { ROOT_PRICE_OPTIONS } from '@/lib/finances/priceSettings';
/** Changing one cell of the loaded campaign's prices by group. */
import {
  PRICE_TECHS,
  priceCellId,
  priceGroup,
  type IPriceCell,
  type PriceTech,
} from '@/types/campaign/options/priceGroups';
import {
  campaignOptionRefusal,
  campaignOptionsWith,
} from '@/types/campaign/options/workingOptions';

import type { ICommandActionResult } from './campaignCommandActions';

import { optionChangeRefusal } from './campaignOptionActions';
import { useCampaignPersistenceStore } from './useCampaignPersistenceStore';
import { useCampaignStore as getCampaignStore } from './useCampaignStore';

export const MOST_PRICE_MULTIPLIER = 100;

/** Why this cell of a known group cannot hold this; undefined when it can. */
export function priceCellRefusal(
  group: string,
  tech: PriceTech,
  cell: unknown,
): string | undefined {
  const known = priceGroup(group);
  if (!known || !PRICE_TECHS.includes(tech))
    return 'There is no such price group.';
  if (cell === undefined) return undefined;
  if (typeof cell !== 'object' || cell === null || Array.isArray(cell))
    return `The price setting of ${known.label} is not valid.`;
  const { multiplier, mayBuy } = cell as Record<string, unknown>;
  if (
    multiplier !== undefined &&
    !(
      typeof multiplier === 'number' &&
      multiplier >= 0 &&
      multiplier <= MOST_PRICE_MULTIPLIER
    )
  )
    return `The price multiplier of ${known.label} must be a number from 0 to ${MOST_PRICE_MULTIPLIER}.`;
  return mayBuy === undefined || typeof mayBuy === 'boolean'
    ? undefined
    : `"May Be Bought" of ${known.label} is either on or off.`;
}

/** Only the two fields a cell has, and undefined when neither is set. */
export function priceCellOf(
  cell: IPriceCell | undefined,
): IPriceCell | undefined {
  const own: IPriceCell = {
    ...(cell?.multiplier === undefined ? {} : { multiplier: cell.multiplier }),
    ...(cell?.mayBuy === undefined ? {} : { mayBuy: cell.mayBuy }),
  };
  return Object.keys(own).length ? own : undefined;
}

/**
 * Sets one cell, or removes it with `undefined`. A root cell has no record of
 * its own: its multiplier is written to the option that holds it, and its
 * buying rule is refused because it is an option of its own.
 */
export function changePriceCell(
  group: string,
  tech: PriceTech,
  cell: IPriceCell | undefined,
): ICommandActionResult {
  const store = getCampaignStore();
  const { campaign } = store.getState();
  if (!campaign) return { applied: false, reason: 'No campaign loaded' };
  const refused =
    optionChangeRefusal(campaign) ?? priceCellRefusal(group, tech, cell);
  if (refused) return { applied: false, reason: refused };

  const { tree, parent, label } = priceGroup(group)!;
  let { options } = campaign;
  if (!parent) {
    if (cell?.multiplier === undefined || cell.mayBuy !== undefined)
      return {
        applied: false,
        reason: `Only the price multiplier of ${label} is set here.`,
      };
    const id = ROOT_PRICE_OPTIONS[tree][tech];
    const reason = campaignOptionRefusal(options, id, cell.multiplier);
    if (reason) return { applied: false, reason };
    options = campaignOptionsWith(options, id, cell.multiplier);
  } else {
    const cells = { ...options.priceGroups };
    const own = priceCellOf(cell);
    if (own) cells[priceCellId(group, tech)] = own;
    else delete cells[priceCellId(group, tech)];
    options = { ...options, priceGroups: cells };
  }
  store.getState().updateCampaign({ options });
  useCampaignPersistenceStore.getState().markDirty();
  return { applied: true };
}
