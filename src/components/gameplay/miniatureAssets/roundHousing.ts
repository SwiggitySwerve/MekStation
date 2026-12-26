/**
 * A launcher in a round housing on a point which asks for one, and the cradle
 * it lies in. drumRack.ts draws the housing itself.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { ISeatHardpoint } from '../miniatureHierarchy/hardpoints';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';
import type { IMiniatureSurface } from './format';
import type { IBox } from './seatBrackets';
import type { ModuleStyle } from './weapons';

import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { type MountLevel, sculpt, surfaces } from './weaponGeometry';
import { drumRack } from './weapons/drumRack';
import { gunFactors, type IGunSizing, seatedExtents } from './weaponSize';

/** The same launcher in a round housing, at its table size in body units. */
export function drumGun(
  style: ModuleStyle,
  level: MountLevel,
  seat: ISeatHardpoint,
  sizing: IGunSizing,
): IMiniatureSurface[] {
  const { width, length } = seatedExtents(seat, style, level, sizing);
  const mouth = gunFactors(style, sizing).mouth!;
  return surfaces(
    sculpt(level, (f) => drumRack(f, style, { width, length, mouth })),
    seat.group,
  );
}

/** A drum may ride a little above the armor, so its saddle bites deeper. */
const DRUM_BITE = 0.55;

/** The cradle under the rear half of a round housing. It is narrower than the
 * drum and stops inside its lower half, so the round outline stays clear. */
export function drumSaddle(f: Sculpt, { lo, hi }: IBox, front: number): void {
  const [width, length, height] = [0, 1, 2].map((d) => hi[d] - lo[d]);
  const top = height * 0.24;
  f.block(
    'cradle',
    M.Frame,
    [0, front - length * 0.7, (top - DRUM_BITE) / 2],
    [width * 0.62, length * 0.42, top + DRUM_BITE],
    0.08,
    0.06,
  );
}
