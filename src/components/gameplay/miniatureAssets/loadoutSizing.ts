/**
 * The same weapon on the same mech has one length. A gun without a printed
 * barrel of its own takes the muzzle of its twin which has one.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { ModuleStyle } from './weapons';

import { isLauncherStyle } from './weapons/layout';
import {
  artistReach,
  gunBox,
  isPortFace,
  isShallow,
  type IGunSizing,
} from './weaponSize';

/** How good a printed barrel is as the length of a weapon. */
enum Source {
  Measured,
  Estimated,
  Lens,
  None,
}

const isCovered = (seat: ISeatHardpoint, giver: ISeatHardpoint) =>
  seat.coveredLengths?.includes(giver.id) ?? false;

/** Whether this weapon was measured here at the length of that lens. A gun so
 * short is a loose plate on armor which does not fit it, and only offline
 * preparation sees the armor. */
const suitsLens = (
  seat: ISeatHardpoint,
  lens: ISeatHardpoint,
  style: ModuleStyle,
) => {
  const { lensLengths = {} } = seat;
  return (
    Object.hasOwn(lensLengths, lens.id) && lensLengths[lens.id].includes(style)
  );
};

/** A face of ports and a covered estimate have no length to give, and a
 * recorded muzzle belongs to the place it was recorded for. The length of a
 * flush lens ranks last, after every barrel. */
function sourceOf(seat: ISeatHardpoint): Source {
  const fit = seat.barrelFit;
  if (!fit || seat.muzzle !== undefined || isPortFace(fit)) return Source.None;
  if (fit.estimated && isCovered(seat, seat)) return Source.None;
  if (isShallow(fit)) return Source.Lens;
  return fit.estimated ? Source.Estimated : Source.Measured;
}

const side = (location: string) => /\b(Left|Right)\b/.exec(location)?.[0];

/** How far a twin is on the mech: at the same location, at the mirrored one,
 * on the same side, or elsewhere. Distances would leave the choice between
 * two arms to the noise between the meshes of the detail levels. */
function apart(a: ISeatHardpoint, b: ISeatHardpoint): number {
  if (a.location === b.location) return 0;
  const [from, to] = [side(a.location), side(b.location)];
  if (!from || !to) return 3;
  if (from === to) return 2;
  return a.location.replace(from, to) === b.location ? 1 : 3;
}

function twinOf(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  seats: readonly ISeatHardpoint[],
): ISeatHardpoint | undefined {
  const own = sourceOf(seat);
  // A lens and a recorded muzzle have their own place.
  if (own >= Source.Lens && artistReach(seat, style) !== undefined) return;
  return seats
    .filter(
      (s) =>
        sourceOf(s) < own &&
        !isCovered(seat, s) &&
        (sourceOf(s) !== Source.Lens || suitsLens(seat, s, style)),
    )
    .sort(
      (a, b) =>
        sourceOf(a) - sourceOf(b) ||
        apart(seat, a) - apart(seat, b) ||
        a.id.localeCompare(b.id, 'en', { numeric: true }),
    )[0];
}

export type SeatSizing = (seat: ISeatHardpoint) => IGunSizing;

type Guns = Iterable<readonly [ISeatHardpoint, readonly ModuleStyle[]]>;

/**
 * The seat which gives the gun on each seat its length, by seat id. Only guns
 * alone on an ordinary seat take part: an extra point was measured with the
 * table's length, and guns which share a bracket have the table's too, as has
 * every launcher.
 */
function twins(
  guns: Guns,
): Map<string, { giver: ISeatHardpoint; style: ModuleStyle }> {
  const groups = new Map<ModuleStyle, ISeatHardpoint[]>();
  for (const [seat, styles] of guns) {
    const [style] = styles;
    if (styles.length !== 1 || seat.extraPoint || isLauncherStyle(style))
      continue;
    groups.set(style, [...(groups.get(style) ?? []), seat]);
  }
  const found = new Map<
    string,
    { giver: ISeatHardpoint; style: ModuleStyle }
  >();
  for (const [style, seats] of groups)
    for (const seat of seats) {
      const giver = twinOf(seat, style, seats);
      if (giver) found.set(seat.id, { giver, style });
    }
  return found;
}

/** One barrel stays on the round socket. The second seat carries the
 * dimensions of one half of the yoke. Mirror it for the first barrel and
 * open both just far enough for the wider of the two full-size receivers. */
function chestCradle(guns: Guns, sizing: IGunSizing) {
  const occupied = new Map(
    Array.from(guns, ([seat, styles]) => [seat.id, { seat, style: styles[0] }]),
  );
  const first = occupied.get('ct-front'),
    second = occupied.get('ct-01-right');
  if (!first?.style || !second?.style || !second.seat.saddle) return;
  const {
    center: [, y, z],
    size,
  } = second.seat.saddle;
  const x = Math.max(
    second.seat.anchor.rest.origin[0],
    gunBox(first.style, sizing).width / 2 + 0.03,
    gunBox(second.style, sizing).width / 2 + 0.03,
  );
  const halves = new Map<string, IGunSizing['cradle']>();
  for (const [side, { seat }] of [
    [-1, first],
    [1, second],
  ] as const) {
    halves.set(seat.id, {
      x: side * x,
      saddle: { center: [side * (size[0] / 2 - x + 0.012), y, z], size },
    });
  }
  return halves;
}

/** The size of the gun on each seat, given every gun of the mech. */
export function loadoutSizing(guns: Guns, sizing: IGunSizing): SeatSizing {
  const occupied =
    sizing.chassisId === 'spider-original' ? Array.from(guns) : undefined;
  const found = twins(occupied ?? guns);
  const cradle = occupied && chestCradle(occupied, sizing);
  return (seat) => {
    const half = cradle?.get(seat.id);
    if (half) return { ...sizing, cradle: half };
    const twin = found.get(seat.id);
    if (!twin) return sizing;
    return { ...sizing, twinReach: artistReach(twin.giver, twin.style) };
  };
}

interface IPlacedGun {
  readonly hardpointId: string;
  readonly style: ModuleStyle;
}

const placedGuns = (
  seats: readonly ISeatHardpoint[],
  placements: readonly IPlacedGun[],
): Guns =>
  seats.map((seat) => [
    seat,
    placements.filter((p) => p.hardpointId === seat.id).map((p) => p.style),
  ]);

/** The seat whose barrel the gun on this seat is as long as: a twin's, its
 * own, or none for the table's length. */
export function lengthGiver(
  seat: ISeatHardpoint,
  seats: readonly ISeatHardpoint[],
  placements: readonly IPlacedGun[],
): string | undefined {
  const twin = twins(placedGuns(seats, placements)).get(seat.id);
  if (twin) return twin.giver.id;
  const [gun, second] = placements.filter((p) => p.hardpointId === seat.id);
  if (gun && !second && artistReach(seat, gun.style) !== undefined)
    return seat.id;
}

/** The same for guns which already have their seats. */
export function placedSizing(
  seats: readonly ISeatHardpoint[],
  placements: readonly IPlacedGun[],
  sizing: IGunSizing,
): SeatSizing {
  return loadoutSizing(placedGuns(seats, placements), sizing);
}
