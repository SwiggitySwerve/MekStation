/**
 * Guns that fill one opening of the body together, and a weapon split over
 * two locations that is drawn at the one which does not own it.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { ISeatRequest } from './extraPointFit';
import type { ModuleStyle } from './weapons';

import { HardpointFacing } from '../miniatureHierarchy/hardpoints';
import { banksOf } from '../miniatureHierarchy/weaponLayouts';
import { holds, MOST_REFIT_PLACES } from './extraPointFit';
import { parseStyle } from './weapons/styles';
import { gunBox, SIZE_TOLERANCE, type IGunSizing } from './weaponSize';

/** The room a gun fills at its table size. */
function roomOf({ style }: ISeatRequest, sizing: IGunSizing): number {
  const { width, height, length } = gunBox(style, sizing);
  return width * height * length;
}

/** Only a standard weapon and its ER twin share priority across variants. */
const bankVariant = (variant?: string) =>
  variant === 'er' ? undefined : variant;

function isLarger(
  gun: ISeatRequest,
  other: ISeatRequest,
  sizing: IGunSizing,
): boolean {
  const [a, b] = [gun, other].map(({ style }) => parseStyle(style));
  const equals =
    a.family === b.family &&
    a.size === b.size &&
    a.rating === b.rating &&
    bankVariant(a.variant) === bankVariant(b.variant);
  return (
    !equals &&
    roomOf(gun, sizing) > roomOf(other, sizing) * (1 + SIZE_TOLERANCE)
  );
}

type ClearanceCheck = (
  seat: ISeatHardpoint,
  styles: readonly ModuleStyle[],
  sizing: IGunSizing,
) => boolean;

/** Who fills an opening which has banks: the first complete bank that no gun
 * outside it is larger than, else the largest gun alone. */
function inOpening(
  seat: ISeatHardpoint,
  there: readonly ISeatRequest[],
  sizing: IGunSizing,
  clear: ClearanceCheck,
) {
  // A complete bank fixes its members before refitting. For identical slots,
  // let a gun with no alternative go first, preserving order between equals.
  const candidates = there.slice();
  if (seat.splitWith !== undefined) {
    const movable = new Set(
      there.filter(
        (gun) =>
          gun.ranked.length > 1 ||
          gun.extras.some((point) => holds(point, gun.style, sizing)),
      ),
    );
    candidates.sort((a, b) => Number(movable.has(a)) - Number(movable.has(b)));
  }
  const styles = candidates.map(({ style }) => style);
  for (const places of banksOf(seat.weaponLayouts, styles)) {
    const chosen = new Set(places.map((i) => candidates[i]));
    const bank = there.filter((gun) => chosen.has(gun));
    const outsized = there.some(
      (gun) =>
        !chosen.has(gun) && bank.every((own) => isLarger(gun, own, sizing)),
    );
    if (
      !outsized &&
      clear(
        seat,
        bank.map(({ style }) => style),
        sizing,
      )
    )
      return { winners: bank, ties: [] };
  }
  // Standard and ER twins tie with each other, but another gun can be
  // larger than just one of them. Check each candidate against the full list.
  const ties = there.filter(
    (gun) => !there.some((other) => isLarger(other, gun, sizing)),
  );
  return { winners: [ties[0]], ties };
}

export interface IBankAssignments {
  readonly inOrder: readonly ISeatRequest[];
  readonly at: Map<ISeatRequest, ISeatHardpoint>;
  readonly fixed: ReadonlySet<ISeatRequest>;
}

/** A tied single in an earlier opening can be part of a later bank. Only
 * explore its alternatives if the ordinary refit still leaves a gun off. */
function* bankChoices(
  requests: readonly ISeatRequest[],
  seats: readonly ISeatHardpoint[],
  now: ReadonlyMap<ISeatHardpoint, ISeatHardpoint>,
  sizing: IGunSizing,
  clear: ClearanceCheck,
  search?: {
    readonly start: number;
    readonly reserved: Map<ISeatRequest, ISeatHardpoint>;
    readonly eligible: Map<ISeatHardpoint, Set<ISeatRequest>>;
  },
): Generator<IBankAssignments> {
  const { reserved, eligible, start } = search ?? {
    reserved: new Map<ISeatRequest, ISeatHardpoint>(),
    eligible: new Map<ISeatHardpoint, Set<ISeatRequest>>(),
    start: 0,
  };
  for (let i = start; i < seats.length; i++) {
    const seat = seats[i];
    const drawn = now.get(seat)!;
    const there = requests.filter(
      (r) =>
        !r.fallback &&
        !reserved.has(r) &&
        r.ranked.some((option) => option.seat === seat),
    );
    if (!there.length) continue;
    const { winners, ties } = inOpening(drawn, there, sizing, clear);
    eligible.set(seat, new Set(ties));
    if (search && ties.length > 1 && i + 1 < seats.length) {
      // Identical styles with the same options are interchangeable here.
      const seen = new Set<string>();
      for (const gun of ties) {
        const key = JSON.stringify([
          gun.style,
          gun.ranked.map((p) => p.seat.id),
          gun.extras.map((p) => p.id),
        ]);
        if (seen.has(key)) continue;
        seen.add(key);
        yield* bankChoices(requests, seats, now, sizing, clear, {
          reserved: new Map(reserved).set(gun, seat),
          eligible: new Map(eligible),
          start: i + 1,
        });
      }
      return;
    }
    for (const gun of winners) reserved.set(gun, seat);
  }
  const at = new Map<ISeatRequest, ISeatHardpoint>();
  const fixed = new Set<ISeatRequest>();
  if (!reserved.size) {
    yield { inOrder: requests, at, fixed };
    return;
  }
  const inOrder = requests.map((request) => {
    const taken = reserved.get(request);
    if (taken && eligible.get(taken)!.size < 2) {
      at.set(request, taken);
      fixed.add(request);
      return request;
    }
    const ranked = request.ranked.filter(
      ({ seat }) => eligible.get(seat)?.has(request) ?? true,
    );
    const candidate = { ...request, ranked };
    if (taken) at.set(candidate, taken);
    return candidate;
  });
  yield { inOrder, at, fixed };
}

/** Keep the first fit on a tie. Retry only the affected location, so two
 * independent sets of banks never multiply each other's choices. */
export function seatBanks(
  requests: readonly ISeatRequest[],
  seats: readonly ISeatHardpoint[],
  now: ReadonlyMap<ISeatHardpoint, ISeatHardpoint>,
  sizing: IGunSizing,
  clear: ClearanceCheck,
  fitOrdinary: (choice: IBankAssignments) => void,
) {
  const openings = seats.filter((seat) =>
    now.get(seat)?.weaponLayouts?.some((layout) => layout.bank),
  );
  const [initial] = bankChoices(requests, openings, now, sizing, clear);
  fitOrdinary(initial);
  const { inOrder, at } = initial;
  const short = inOrder.filter((gun) => !at.has(gun));
  for (const location of new Set(short.map((r) => r.mount.location))) {
    const here = openings.filter((seat) => seat.location === location);
    if (
      here.length < 2 ||
      seats.filter((seat) => seat.location === location).length >
        MOST_REFIT_PLACES
    )
      continue;
    const local = inOrder.filter((r) => r.mount.location === location);
    let count = local.filter((gun) => at.has(gun)).length;
    const original = requests.filter((r) => r.mount.location === location);
    const choices = bankChoices(original, here, now, sizing, clear, {
      reserved: new Map(),
      eligible: new Map(),
      start: 0,
    });
    choices.next(); // Already tried in loadout order.
    for (const choice of choices) {
      // Rebuild ordinary assignments from these reservations. Refitting
      // alone would lose bore priority, launcher spacing and spare order.
      fitOrdinary(choice);
      if (choice.at.size <= count) continue;
      count = choice.at.size;
      local.forEach((request, i) => {
        const seat = choice.at.get(choice.inOrder[i]);
        if (seat) at.set(request, seat);
        else at.delete(request);
      });
      if (count === local.length) break;
    }
  }
  return { inOrder, at };
}

/** The housing must explicitly name the owner and hold this weapon's
 * other slots on the requested facing. Never change the canonical loadout. */
export function showsSplit(
  seat: ISeatHardpoint,
  { location, splitSlots, isRearMounted }: IMiniatureMount,
): boolean {
  return (
    seat.splitWith !== undefined &&
    seat.splitWith === location &&
    seat.location === splitSlots?.location &&
    splitSlots.slots.length > 0 &&
    seat.facing ===
      (isRearMounted ? HardpointFacing.REAR : HardpointFacing.FRONT)
  );
}
