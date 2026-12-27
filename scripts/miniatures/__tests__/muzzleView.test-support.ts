/**
 * Looks at every gun of the given loadouts along its line of fire, and measures
 * how much of its muzzle or launcher face the body or other hardware hides.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Ray, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  DRUM_RISE,
  drumReach,
  drumRows,
  isLauncherStyle,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import { gunFactors } from '@/components/gameplay/miniatureAssets/weaponSize';

import { firstHit, meshTree } from '../mounts/checks';
import {
  fittedGuns,
  type IDrawnGun,
  type IFittedView,
} from './fittedGuns.test-support';
import { hasFaces, type Tree } from './meshRays.test-support';

/** Farther out than any part of a model at either detail level. */
const AHEAD = 200;
/** `ahead` is how much of the outline has to lie at the front or ahead of it,
 * so a sight or a lip which reaches farther ahead does not count as the front.
 * What lies as far as `deep` behind the front belongs to the muzzle: for a
 * launcher the bottoms of its tubes, but not the edge of its housing. `face` is
 * how much of the outline the muzzle fills at least: of a barrel little, of a
 * launcher most. */
const BARREL = { ahead: 0.06, deep: 1.2, face: 0.06 };
const LAUNCHER = { ahead: 0.35, deep: 1, face: 0.6 };
const STEPS = 40;

/** How far the tubes of a launcher reach from the middle of its round housing,
 * walls included. Only the rim lies farther out. */
function tubeReach({ seat, style, sizing }: IDrawnGun): number {
  const rows = seat.extraPoint?.drum && drumRows(style);
  if (!rows) return Infinity;
  return (drumReach(rows) + DRUM_RISE / 2) * gunFactors(style, sizing).mouth!;
}

/** The share of a gun's muzzle which lies behind its own bracket or behind
 * something else. The cradle under a round housing may touch its rim, but not
 * cover any part of a tube. */
export function hiddenShare(
  drawn: IDrawnGun,
  others: readonly IMiniatureSurface[],
  body?: Tree,
): number {
  const { seat, style, surfaces, supports } = drawn;
  // A gun may fire back as well as ahead.
  const sign = Math.sign(seat.anchor.rest.forward[1]);
  const [gun, rest, own] = [surfaces, others, supports].map(meshTree);
  const reach = tubeReach(drawn);
  const { min, max } = gun.box;
  const ray = new Ray(new Vector3(), new Vector3(0, -sign, 0));
  const hit = new Vector3();
  const points: { readonly away: number; readonly hidden: boolean }[] = [];
  for (let i = 0; i < STEPS; i++)
    for (let j = 0; j < STEPS; j++) {
      ray.origin.set(
        min.x + ((max.x - min.x) * (i + 0.5)) / STEPS,
        sign * AHEAD,
        min.z + ((max.z - min.z) * (j + 0.5)) / STEPS,
      );
      const away = firstHit(gun, ray, hit);
      if (Number.isFinite(away)) {
        const rim =
          Math.hypot(
            ray.origin.x - (min.x + max.x) / 2,
            ray.origin.z - (min.z + max.z) / 2,
          ) > reach;
        const hidden =
          (body !== undefined && firstHit(body, ray, hit) < away) ||
          firstHit(rest, ray, hit) < away ||
          (!rim && firstHit(own, ray, hit) < away);
        points.push({ away, hidden });
      }
    }
  const kind = isLauncherStyle(style) ? LAUNCHER : BARREL;
  points.sort((a, b) => a.away - b.away);
  const front = points[Math.ceil(kind.ahead * STEPS ** 2) - 1]?.away;
  const face = points.filter(({ away }) => away <= front + kind.deep);
  if (face.length < kind.face * STEPS ** 2)
    throw Error(`No muzzle to see on ${seat.id} ${style}`);
  return face.filter(({ hidden }) => hidden).length / face.length;
}

/** Every gun whose muzzle is partly hidden along its line of fire. */
export function hiddenMuzzles({ surfaces: body, ...view }: IFittedView) {
  if (!hasFaces(body)) throw Error(`${view.assetId} has no body`);
  // The same armor stands behind every loadout. Build its tree once.
  const armor = meshTree(body);
  return fittedGuns(view).flatMap(({ id, guns }) =>
    guns.flatMap((gun) => {
      const others = guns
        .filter((g) => g !== gun)
        .flatMap((g) => [...g.surfaces, ...g.supports]);
      const share = hiddenShare(gun, others, armor);
      return share
        ? [
            `${id}: ${gun.seat.id} ${gun.style}, ${(share * 100).toFixed(1)}% hidden`,
          ]
        : [];
    }),
  );
}
