/**
 * A launcher in a round housing on a point which asks for one, and the cradle
 * it lies in. drumRack.ts draws the housing itself.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IDrumGap, ISeatSaddle } from '../miniatureHierarchy/hardpoints';
import type { Sculpt } from '../miniatureWorkshop/sculpture/sculpt';
import type { MechPartGroup } from '../tabletop/mechKitParts';
import type { IMiniatureSurface } from './format';
import type { ModuleStyle } from './weapons';

import { MechPartMaterial as M } from '../tabletop/mechKitParts';
import { overPost } from './seatBrackets';
import { type MountLevel, sculpt, surfaces } from './weaponGeometry';
import { drumRack } from './weapons/drumRack';
import { drumRows } from './weapons/layout';
import { gunFactors, type IGunBox, type IGunSizing } from './weaponSize';

/** The launcher in the round housing `drumBox` gives it, in body units. */
export function drumGun(
  style: ModuleStyle,
  level: MountLevel,
  group: MechPartGroup,
  { width, length }: IGunBox,
  sizing: IGunSizing,
): IMiniatureSurface[] {
  const mouth = gunFactors(style, sizing).mouth!;
  return surfaces(
    sculpt(level, (f) =>
      drumRack(f, drumRows(style)!, { width, length, mouth }),
    ),
    group,
  );
}

/** How far above its point a round housing lies: down on it while it fits
 * between the two edges beside it, and otherwise on both edges. */
export function drumLift(width: number, { gap, rise }: IDrumGap): number {
  if (width <= gap) return 0;
  return Math.max(0, rise + Math.sqrt(width ** 2 - gap ** 2) / 2 - width / 2);
}

/** A drum may ride a little above the armor, so its saddle bites deeper. */
const DRUM_BITE = 0.55;

/** The cradle under the rear half of a round housing. It is narrower than the
 * drum and stops inside its lower half, so the round outline stays clear. */
export function drumSaddle(
  f: Sculpt,
  { width, length }: IGunBox,
  front: number,
  lift: number,
  post?: ISeatSaddle,
): void {
  const top = lift + width * 0.24;
  const [y, reach] = overPost(front - length * 0.7, length * 0.42, post);
  f.block(
    'cradle',
    M.Frame,
    [0, y, (top - DRUM_BITE) / 2],
    [width * 0.62, reach, top + DRUM_BITE],
    0.08,
    0.06,
  );
}
