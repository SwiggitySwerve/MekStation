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
import { plainRoundNote } from '@/utils/equipment/roundBattleNote';
import { plural } from '@/utils/formatting/plural';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import {
  AMMO_FEED_ORDER_PREFIX,
  locationName,
  titleCase,
} from './ammoFeedOrder';
import {
  atmRound,
  binsFor,
  heldRound,
  isLooseInfernoBin,
  roundsInBin,
} from './ammoTracking/state';
import { isAMSMount } from './amsEligibility';
import { isNamedRound } from './artillery/rounds';
import { getLiveWeaponLegality } from './attackLegality';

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

/** What the player can tell one round from another by. */
const kindOf = (bin: IAmmoSlotState): string =>
  [
    ROUND_WORD[heldRound(bin.weaponType) ?? ''] ??
      (isLooseInfernoBin(bin)
        ? 'Inferno'
        : (atmRound(bin)?.toUpperCase() ?? '')),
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
  const ammo = usableAmmo(unit);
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
      // An artillery order names its special round itself.
      (bin) =>
        !isNamedRound(bin) &&
        bin.weaponId === undefined &&
        roundsInBin(bin, ammoType) > 0,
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
        weaponId: `${AMMO_FEED_ORDER_PREFIX}${weaponId}:${bin.binId}`,
        on: true,
        label: `Feed ${name} from ${from}, ${plural(roundsInBin(bin, ammoType), 'round')}`,
        detail: [
          'The weapon draws from this bin until it is empty or another is chosen.',
          plainRoundNote(bin.munition),
        ]
          .filter(Boolean)
          .join(' '),
      };
    });
  });
}
