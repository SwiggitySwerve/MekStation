/**
 * What a given feed order does and reads as. The offers are in
 * `ammoFeedChoice.ts`, which needs the weapon catalog; a reader of the log
 * does not.
 */
import type { IUnitGameState } from '@/types/gameplay';

import { heldRound } from './ammoTracking/state';
import { normalizeWeaponMountLocation } from './hullDownRestrictions';

/** The `weaponId` of a feed order: `feed:<weapon id>:<bin id>`. */
export const AMMO_FEED_ORDER_PREFIX = 'feed:';

export const titleCase = (text: string, separator: string): string =>
  text
    .split(separator)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(separator === '_' ? ' ' : separator);

export const locationName = (location: string | undefined): string =>
  titleCase(normalizeWeaponMountLocation(location) ?? '', '_');

export function isAmmoFeedOrder(order: string): boolean {
  return order.startsWith(AMMO_FEED_ORDER_PREFIX);
}

/** The weapon and bin an order names; no bin id holds a colon. */
function parse(order: string): { weaponId: string; binId: string } {
  const at = order.lastIndexOf(':');
  return {
    weaponId: order.slice(AMMO_FEED_ORDER_PREFIX.length, at),
    binId: order.slice(at + 1),
  };
}

/**
 * The unit after the order: the weapon's mark moves to the chosen bin from any
 * other bin of the same round, so an LB-X keeps one choice for slugs and one
 * for clusters.
 */
export function withAmmoFeed(
  unit: IUnitGameState,
  order: string,
): IUnitGameState {
  const { weaponId, binId } = parse(order);
  const chosen = unit.ammoState?.[binId];
  if (!chosen) return unit;
  const round = heldRound(chosen.weaponType);
  return {
    ...unit,
    ammoState: Object.fromEntries(
      Object.entries(unit.ammoState ?? {}).map(([id, bin]) => {
        if (heldRound(bin.weaponType) !== round) return [id, bin];
        const { feeds, ...rest } = bin;
        const others = (feeds ?? []).filter((other) => other !== weaponId);
        const marked = id === binId ? [...others, weaponId] : others;
        return [id, marked.length ? { ...rest, feeds: marked } : rest];
      }),
    ),
  };
}

/** What the order reads as in the event log. */
export function ammoFeedOrderText(order: string): string {
  // A catalog bin's id starts with the location it is in.
  const location =
    /^(head|(?:center|left|right)_torso|(?:left|right)_(?:arm|leg))-/.exec(
      parse(order).binId,
    )?.[1];
  return location
    ? `feeds a weapon from its ${locationName(location).toLowerCase()} ammunition`
    : "changes a weapon's ammunition feed";
}
