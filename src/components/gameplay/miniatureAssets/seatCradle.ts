/**
 * Two guns on one center socket. Each stands on its own half of a cradle, and
 * the halves open evenly, just far enough for the wider gun at full size.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { ModuleStyle } from './weapons';

import { gunBox, type IGunSizing } from './weaponSize';

/** Air between the two guns, on each side of the center line. */
const GAP = 0.03;
/** Half of the open seam between the two halves. */
const SEAM = 0.012;

export type SeatCradle = NonNullable<IGunSizing['cradle']>;

/** The half under each gun, by seat, where both seats of a cradle have one. */
export function openCradles(
  guns: readonly (readonly [ISeatHardpoint, readonly ModuleStyle[]])[],
  sizing: IGunSizing,
): ReadonlyMap<string, SeatCradle> {
  const halves = new Map<string, SeatCradle>();
  for (const [seat, [style]] of guns) {
    const partner = seat.extraPoint?.cradle;
    if (partner === undefined || !style || !seat.saddle) continue;
    const [other, [first] = []] = guns.find(([s]) => s.id === partner) ?? [];
    if (!other || !first) continue;
    const offset = seat.anchor.rest.origin[0];
    const x = Math.max(
      Math.abs(offset),
      gunBox(first, sizing).width / 2 + GAP,
      gunBox(style, sizing).width / 2 + GAP,
    );
    const { center, size } = seat.saddle;
    const [, y, z] = center;
    const side = Math.sign(offset);
    for (const [id, sign] of [
      [other.id, -side],
      [seat.id, side],
    ] as const)
      halves.set(id, {
        x: sign * x,
        saddle: { center: [sign * (size[0] / 2 - x + SEAM), y, z], size },
      });
  }
  return halves;
}
