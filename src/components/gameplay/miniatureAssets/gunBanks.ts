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

/** Positive when the first gun has priority, zero for a tie. */
function compareSize(
  gun: ISeatRequest,
  other: ISeatRequest,
  sizing: IGunSizing,
): number {
  const [a, b] = [gun, other].map(({ style }) => parseStyle(style));
  const equals =
    a.family === b.family &&
    a.size === b.size &&
    a.rating === b.rating &&
    bankVariant(a.variant) === bankVariant(b.variant);
  if (equals) return 0;
  const left = roomOf(gun, sizing);
  const right = roomOf(other, sizing);
  if (left > right * (1 + SIZE_TOLERANCE)) return 1;
  if (right > left * (1 + SIZE_TOLERANCE)) return -1;
  return 0;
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
): readonly ISeatRequest[] {
  const styles = there.map(({ style }) => style);
  for (const places of banksOf(seat.weaponLayouts, styles)) {
    const bank = places.map((i) => there[i]);
    const outsized = there.some(
      (gun) =>
        !bank.includes(gun) &&
        bank.every((own) => compareSize(gun, own, sizing) > 0),
    );
    if (
      !outsized &&
      clear(
        seat,
        bank.map(({ style }) => style),
        sizing,
      )
    )
      return bank;
  }
  // Use the same size rule for a lone occupant. Keep the first gun on ties.
  return [
    there.reduce((best, gun) =>
      compareSize(gun, best, sizing) > 0 ? gun : best,
    ),
  ];
}

interface IBankAssignments {
  readonly inOrder: readonly ISeatRequest[];
  readonly at: Map<ISeatRequest, ISeatHardpoint>;
  readonly fixed: ReadonlySet<ISeatRequest>;
}

/** Reserve complete banks. When a lone gun wins, another gun tied for the
 * opening can still take it during a refit if that avoids leaving a gun off. */
export function seatBanks(
  requests: readonly ISeatRequest[],
  seats: readonly ISeatHardpoint[],
  now: ReadonlyMap<ISeatHardpoint, ISeatHardpoint>,
  sizing: IGunSizing,
  clear: ClearanceCheck,
): IBankAssignments {
  const reserved = new Map<ISeatRequest, ISeatHardpoint>();
  const eligible = new Map<ISeatHardpoint, Set<ISeatRequest>>();
  for (const seat of seats) {
    const drawn = now.get(seat);
    if (!drawn?.weaponLayouts?.some(({ bank }) => bank)) continue;
    const there = requests.filter(
      (r) =>
        !r.fallback &&
        !reserved.has(r) &&
        r.ranked.some((option) => option.seat === seat),
    );
    if (!there.length) continue;
    const winners = inOpening(drawn, there, sizing, clear);
    for (const gun of winners) reserved.set(gun, seat);
    const ties =
      winners.length === 1
        ? there.filter((gun) => compareSize(gun, winners[0], sizing) === 0)
        : [];
    eligible.set(seat, new Set(ties));
  }
  const at = new Map<ISeatRequest, ISeatHardpoint>();
  const fixed = new Set<ISeatRequest>();
  if (!reserved.size) return { inOrder: requests, at, fixed };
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
  return { inOrder, at, fixed };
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
