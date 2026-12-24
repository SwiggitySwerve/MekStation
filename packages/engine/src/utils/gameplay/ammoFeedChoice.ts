/**
 * The order that picks the bin a weapon draws from, as MegaMek's player picks
 * it in the firing phase (AmmoType.java:17165-17206, 48fcb2f64). The choice is
 * marked on the bin (`feeds`), and `ammoTracking/state.ts` draws a marked bin
 * first; the mode still decides which bins a shot may draw from, and an empty
 * or missing choice leaves the usual order.
 *
 * The ammunition catalog holds no caseless rounds, so nothing here keeps them
 * apart (AmmoType.java:17195-17197).
 */
import type {
  IAmmoSlotState,
  IEquipmentOrder,
  IUnitGameState,
} from '@/types/gameplay';

import { getWeaponData } from '@/engine/adapters/CompendiumAdapter.weaponData';

import {
  binsFor,
  heldRound,
  isInfernoBin,
  roundsInBin,
} from './ammoTracking/state';
import { isAMSMount } from './amsEligibility';
import { getLiveWeaponLegality } from './attackLegality';
import { normalizeWeaponMountLocation } from './hullDownRestrictions';

/** The `weaponId` of a feed order: `feed:<weapon id>:<bin id>`. */
const ORDER_PREFIX = 'feed:';

const ROUND_WORD: Readonly<Record<string, string>> = {
  slug: 'Slug',
  cluster: 'Cluster',
  lrm: 'LRM',
  srm: 'SRM',
  homing: 'Homing',
  explosive: 'Explosive',
  haywire: 'Haywire',
  nemesis: 'Nemesis',
  ecm: 'ECM',
};

const titleCase = (text: string, separator: string): string =>
  text
    .split(separator)
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(separator === '_' ? ' ' : separator);

const locationName = (location: string | undefined): string =>
  titleCase(normalizeWeaponMountLocation(location) ?? '', '_');

/** What the player can tell one round from another by. */
const kindOf = (bin: IAmmoSlotState): string =>
  [
    ROUND_WORD[heldRound(bin.weaponType) ?? ''] ??
      (isInfernoBin(bin) ? 'Inferno' : ''),
    bin.munition ? titleCase(bin.munition, '-') : '',
  ]
    .filter(Boolean)
    .join(' ');

/**
 * The bins worth choosing: one for each other kind or location, among the bins
 * of the round a mode fires now. A Static Ammo Feed keeps the kind it draws
 * (AmmoType.java:17199-17205).
 */
function otherBins(
  bins: readonly IAmmoSlotState[],
  staticFeed: boolean,
): readonly IAmmoSlotState[] {
  const fed = new Map<string | undefined, IAmmoSlotState>();
  const offered = new Set<string>();
  const key = (bin: IAmmoSlotState) =>
    `${heldRound(bin.weaponType)} ${kindOf(bin)} ${bin.location}`;
  return bins.filter((bin) => {
    const round = heldRound(bin.weaponType);
    const now = fed.get(round);
    if (!now) {
      fed.set(round, bin);
      return false;
    }
    if (key(bin) === key(now) || offered.has(key(bin))) return false;
    if (staticFeed && kindOf(bin) !== kindOf(now)) return false;
    offered.add(key(bin));
    return true;
  });
}

/**
 * One order for each other bin a weapon could draw from, for every weapon that
 * works and has no target yet. An anti-missile system picks its own bin.
 */
export function ammoFeedOrders(
  unit: IUnitGameState,
  declared: readonly string[],
): readonly IEquipmentOrder[] {
  const ammo = unit.ammoState;
  // A platoon's or a squad's rounds are counted by their own rules.
  if (!ammo || unit.smallUnitWeaponsById) return [];
  const weapons = Object.entries(unit.weaponFirepowerById ?? {});
  return weapons.flatMap(([weaponId, { ammoType }]) => {
    const location = unit.weaponLocationById?.[weaponId];
    if (
      !ammoType ||
      declared.includes(weaponId) ||
      isAMSMount(weaponId, ammoType) ||
      !getLiveWeaponLegality({ id: weaponId, location }, unit).legal
    )
      return [];
    const bins = binsFor(ammo, ammoType, weaponId).filter(
      (bin) => bin.weaponId === undefined && roundsInBin(bin, ammoType) > 0,
    );
    // Two of one launcher in one place are told apart by a number.
    const twins = weapons.filter(
      ([id, other]) =>
        other.ammoType === ammoType &&
        unit.weaponLocationById?.[id] === location,
    );
    const type = getWeaponData(ammoType)?.name ?? ammoType;
    const number = twins.findIndex(([id]) => id === weaponId) + 1;
    const name = `${type}${twins.length > 1 ? ` #${number}` : ''} (${locationName(location)})`;
    const staticFeed =
      unit.weaponQuirks?.[weaponId]?.includes('static_feed') === true;
    return otherBins(bins, staticFeed).map((bin) => {
      const from = [locationName(bin.location), kindOf(bin)]
        .filter(Boolean)
        .join(' ');
      return {
        weaponId: `${ORDER_PREFIX}${weaponId}:${bin.binId}`,
        on: true,
        label: `Feed ${name} from ${from}, ${roundsInBin(bin, ammoType)} rounds`,
        detail:
          'The weapon draws from this bin until it is empty or another is chosen.',
      };
    });
  });
}

export function isAmmoFeedOrder(order: string): boolean {
  return order.startsWith(ORDER_PREFIX);
}

/** The weapon and bin an order names; no bin id holds a colon. */
function parse(order: string): { weaponId: string; binId: string } {
  const at = order.lastIndexOf(':');
  return {
    weaponId: order.slice(ORDER_PREFIX.length, at),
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
