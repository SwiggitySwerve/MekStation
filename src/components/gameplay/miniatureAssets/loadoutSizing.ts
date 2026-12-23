/**
 * The same weapon on the same mech has one length. A gun without a printed
 * barrel of its own takes the muzzle of its twin which has one.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { FrameVec3 } from '../miniatureHierarchy/frames';
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { ModuleStyle } from './weapons';

import { artistReach, isShallow, type IGunSizing } from './weaponSize';

/** How good a printed barrel is as the length of a weapon. */
enum Source {
  Measured,
  Estimated,
  None,
}

/** A flush lens and an unusable estimate have no length to give, and a
 * recorded muzzle belongs to the place it was recorded for. */
function sourceOf(seat: ISeatHardpoint): Source {
  const fit = seat.barrelFit;
  if (!fit || fit.blocked || seat.muzzle !== undefined || isShallow(fit))
    return Source.None;
  return fit.estimated ? Source.Estimated : Source.Measured;
}

/** Distance to the seat or to its place on the other side of the mech. */
function distance(a: ISeatHardpoint, b: ISeatHardpoint): number {
  const [x, ...rest] = a.anchor.rest.origin;
  const to: FrameVec3 = b.anchor.rest.origin;
  const off = rest.map((v, i) => v - to[i + 1]);
  return Math.min(Math.hypot(x - to[0], ...off), Math.hypot(x + to[0], ...off));
}

function twinOf(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  seats: readonly ISeatHardpoint[],
): ISeatHardpoint | undefined {
  const own = sourceOf(seat);
  // A lens and a recorded muzzle have their own place.
  if (own === Source.None && artistReach(seat, style) !== undefined) return;
  return seats
    .filter((s) => sourceOf(s) < own)
    .sort(
      (a, b) =>
        sourceOf(a) - sourceOf(b) ||
        distance(seat, a) - distance(seat, b) ||
        a.id.localeCompare(b.id, 'en', { numeric: true }),
    )[0];
}

export type SeatSizing = (seat: ISeatHardpoint) => IGunSizing;

/**
 * The size of the gun on each seat, given every gun of the mech. Only guns
 * alone on an ordinary seat take part: an extra point was measured with the
 * table's length, and guns which share a bracket have the table's too.
 */
export function loadoutSizing(
  guns: Iterable<readonly [ISeatHardpoint, readonly ModuleStyle[]]>,
  sizing: IGunSizing,
): SeatSizing {
  const groups = new Map<ModuleStyle, ISeatHardpoint[]>();
  for (const [seat, styles] of guns) {
    const [style] = styles;
    if (styles.length !== 1 || seat.extraPoint) continue;
    groups.set(style, [...(groups.get(style) ?? []), seat]);
  }
  const sized = new Map<string, IGunSizing>();
  for (const [style, seats] of groups)
    for (const seat of seats) {
      const twin = twinOf(seat, style, seats);
      if (!twin) continue;
      const twinReach = artistReach(twin, style);
      sized.set(seat.id, { ...sizing, twinReach });
    }
  return (seat) => sized.get(seat.id) ?? sizing;
}

/** The same for guns which already have their seats. */
export function placedSizing(
  seats: readonly ISeatHardpoint[],
  placements: readonly {
    readonly hardpointId: string;
    readonly style: ModuleStyle;
  }[],
  sizing: IGunSizing,
): SeatSizing {
  return loadoutSizing(
    seats.map((seat) => [
      seat,
      placements.filter((p) => p.hardpointId === seat.id).map((p) => p.style),
    ]),
    sizing,
  );
}
