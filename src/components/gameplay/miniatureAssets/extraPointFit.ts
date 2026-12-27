/**
 * Which guns stand on the extra connection points of a location. An extra
 * point takes only a gun it was measured large enough for. Where the first
 * choice leaves a gun off, the points of that location are chosen again.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { ModuleStyle } from './weapons';
import type { IGunSizing } from './weaponSize';

import { MountLevel } from './weaponGeometry';
import { seatedExtents } from './weaponSize';

/**
 * How far a gun's table size may pass an extra point's room: the two detail
 * models differ by about this much, and the room was measured with one size.
 */
const MODEL_SPREAD = 0.02;
/** With more points than this in one location, the first choice stands. */
export const MOST_REFIT_PLACES = 12;

export interface ISeatRequest {
  readonly mount: IMiniatureMount;
  readonly style: ModuleStyle;
  /** The ordinary seats it may take, best first. */
  readonly ranked: readonly {
    readonly seat: ISeatHardpoint;
    readonly priority: number;
  }[];
  /** A rear gun without an ordinary rear seat falls back to the front. */
  readonly fallback: boolean;
  /** Rear extra points, which such a gun takes before a front seat. */
  readonly aft: readonly ISeatHardpoint[];
  /** Extra points it may take once the ordinary seats have their guns. */
  readonly extras: readonly ISeatHardpoint[];
  seat: ISeatHardpoint;
}

export function holds(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  sizing: IGunSizing,
): boolean {
  const room = seat.extraPoint!;
  // The size table gives the studio model's size. Using it for both levels
  // also makes a point take a gun at both or at neither.
  const size = seatedExtents(seat, style, MountLevel.Studio, sizing);
  return (['width', 'height', 'length'] as const).every(
    (axis) => size[axis] <= room[axis] * (1 + MODEL_SPREAD),
  );
}

/** A choice of points for the guns from one of them to the last. */
interface IFit {
  readonly held: number;
  /** Guns on a point they should fill first. */
  readonly first: number;
  /** Guns which left the point of the first choice. */
  readonly moved: number;
  readonly seats: readonly (ISeatHardpoint | undefined)[];
}

/** More guns held, then more first points filled, then fewer guns moved. */
function isBetter(a: IFit, b: IFit): boolean {
  return (a.held - b.held || a.first - b.first || b.moved - a.moved) > 0;
}

/**
 * Choose the points of one location again, by fit, where the first choice in
 * `at` left a gun off. As many guns as possible are held, whatever the order
 * of the loadout. Ordinary seats fill first, rear extra points before them
 * for a rear gun without a rear seat. Otherwise as few guns as possible move,
 * and between equals the earlier gun of the loadout keeps its point.
 */
export function refit(
  guns: readonly ISeatRequest[],
  at: Map<ISeatRequest, ISeatHardpoint>,
  sizing: IGunSizing,
  pairs: (seat: ISeatHardpoint, styles: readonly ModuleStyle[]) => boolean,
): void {
  const choices = guns.map((gun) => [
    ...gun.ranked.map(({ seat }) => seat),
    ...gun.extras.filter((seat) => holds(seat, gun.style, sizing)),
  ]);
  if (new Set(choices.flat()).size > MOST_REFIT_PLACES) return;
  const on = new Map<ISeatHardpoint, readonly ModuleStyle[]>();
  const known = new Map<string, IFit>();
  // Only a bracket or a pod takes a second gun. Elsewhere it is enough to
  // know that a point is taken, which keeps the search small.
  const bracket = (seat: ISeatHardpoint) =>
    !seat.extraPoint && !!(seat.weaponLayouts || seat.podFace);
  const solve = (i: number): IFit => {
    if (i === guns.length) return { held: 0, first: 0, moved: 0, seats: [] };
    const taken = [...on].map(([seat, styles]) =>
      bracket(seat) ? seat.id + ':' + styles.join() : seat.id,
    );
    const key = i + '|' + taken.sort().join('|');
    let best = known.get(key);
    if (best) return best;
    const gun = guns[i];
    const before = at.get(gun);
    // The point it has comes first, so that it wins between equals.
    for (const seat of new Set([before, ...choices[i], undefined])) {
      const styles = seat && on.get(seat);
      // A second gun needs a reviewed bracket or a paired pod.
      if (
        styles &&
        (!bracket(seat) ||
          styles.length > 1 ||
          !pairs(seat, [...styles, gun.style]))
      )
        continue;
      const first =
        !!seat &&
        (gun.fallback ? gun.aft.includes(seat) : !seat.extraPoint && !styles);
      if (seat) on.set(seat, [...(styles ?? []), gun.style]);
      const rest = solve(i + 1);
      if (styles) on.set(seat, styles);
      else if (seat) on.delete(seat);
      const fit = {
        held: rest.held + Number(!!seat),
        first: rest.first + Number(first),
        moved: rest.moved + Number(seat !== before),
        seats: [seat, ...rest.seats],
      };
      if (!best || isBetter(fit, best)) best = fit;
    }
    known.set(key, best!);
    return best!;
  };
  solve(0).seats.forEach((seat, i) => {
    if (seat) at.set(guns[i], seat);
    else at.delete(guns[i]);
  });
}
