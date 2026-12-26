/**
 * Guns that fill one opening of the body together, and a weapon split over
 * two locations that is drawn at the one which does not own it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { ISeatRequest } from './extraPointFit';

import { banksOf } from '../miniatureHierarchy/weaponLayouts';
import { parseStyle } from './weapons/styles';
import { gunBox, SIZE_TOLERANCE, type IGunSizing } from './weaponSize';

/** The room a gun fills at its table size. */
function roomOf({ style }: ISeatRequest, sizing: IGunSizing): number {
  const { width, height, length } = gunBox(style, sizing);
  return width * height * length;
}

/** Whether a gun is larger than another one. Two versions of one weapon, such
 * as a laser and its longer ER twin, are equals. */
function isLarger(
  gun: ISeatRequest,
  other: ISeatRequest,
  sizing: IGunSizing,
): boolean {
  const [a, b] = [gun, other].map(({ style }) => parseStyle(style));
  const equals =
    a.family === b.family && a.size === b.size && a.rating === b.rating;
  return (
    !equals &&
    roomOf(gun, sizing) > roomOf(other, sizing) * (1 + SIZE_TOLERANCE)
  );
}

/** Who fills an opening which has banks: the first complete bank that no gun
 * outside it is larger than, else the largest gun alone. */
function inOpening(
  seat: ISeatHardpoint,
  there: readonly ISeatRequest[],
  sizing: IGunSizing,
): readonly ISeatRequest[] {
  const styles = there.map(({ style }) => style);
  for (const places of banksOf(seat.weaponLayouts, styles)) {
    const bank = places.map((i) => there[i]);
    const outsized = there.some(
      (gun) =>
        !bank.includes(gun) && bank.every((own) => isLarger(gun, own, sizing)),
    );
    if (!outsized) return bank;
  }
  // Array.sort is stable: of two equal guns the earlier one comes first.
  return [...there]
    .sort((a, b) => roomOf(b, sizing) - roomOf(a, sizing))
    .slice(0, 1);
}

/** Fill every opening which has banks and record its guns in `at`. The other
 * requests come back without the seats that are taken now. `now` gives each
 * seat as it is drawn, with the banks of a points file. */
export function seatBanks(
  requests: readonly ISeatRequest[],
  seats: readonly ISeatHardpoint[],
  now: ReadonlyMap<ISeatHardpoint, ISeatHardpoint>,
  at: Map<ISeatRequest, ISeatHardpoint>,
  sizing: IGunSizing,
): readonly ISeatRequest[] {
  const taken = new Set<ISeatHardpoint>();
  for (const seat of seats) {
    const drawn = now.get(seat);
    if (!drawn?.weaponLayouts?.some(({ bank }) => bank)) continue;
    const there = requests.filter(
      (r) =>
        !r.fallback &&
        !at.has(r) &&
        r.ranked.some((option) => option.seat === seat),
    );
    if (!there.length) continue;
    taken.add(seat);
    for (const gun of inOpening(drawn, there, sizing)) at.set(gun, seat);
  }
  if (!taken.size) return requests;
  return requests.map((request) => {
    if (at.has(request)) return request;
    const ranked = request.ranked.filter(({ seat }) => !taken.has(seat));
    return { ...request, ranked, seat: ranked[0]?.seat ?? request.extras[0] };
  });
}

/** A split weapon belongs to one location in the rules. A seat of its other
 * location may be the one which shows it, and loses it with that location. */
export const showsSplit = (
  seat: ISeatHardpoint,
  { location, splitSlots }: IMiniatureMount,
): boolean =>
  seat.splitWith !== undefined &&
  seat.splitWith === location &&
  seat.location === splitSlots?.location;

/** The loadout with every split weapon at the location which shows it. */
export const whereDrawn = (
  loadout: readonly IMiniatureMount[],
  seats: readonly ISeatHardpoint[],
): readonly IMiniatureMount[] =>
  loadout.map((mount) => {
    const seat = seats.find((s) => showsSplit(s, mount));
    return seat ? { ...mount, location: seat.location } : mount;
  });
