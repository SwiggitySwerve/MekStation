/**
 * Guns that fill one opening of the body together, and a weapon split over
 * two locations that is drawn at the one which does not own it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { ISeatRequest } from './extraPointFit';

import { bankOf } from '../miniatureHierarchy/weaponLayouts';

/** Seat every bank whose guns are all there and record its guns in `at`. The
 * other requests come back without the seats that are taken now. `now` gives
 * each seat as it is drawn, with the banks of a points file. */
export function seatBanks(
  requests: readonly ISeatRequest[],
  seats: readonly ISeatHardpoint[],
  now: ReadonlyMap<ISeatHardpoint, ISeatHardpoint>,
  at: Map<ISeatRequest, ISeatHardpoint>,
): readonly ISeatRequest[] {
  const taken = new Set<ISeatHardpoint>();
  for (const seat of seats) {
    const there = requests.filter(
      (r) =>
        !r.fallback &&
        !at.has(r) &&
        r.ranked.some((option) => option.seat === seat),
    );
    const bank = bankOf(
      now.get(seat)?.weaponLayouts,
      there.map(({ style }) => style),
    );
    if (!bank) continue;
    taken.add(seat);
    for (const i of bank) at.set(there[i], seat);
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
