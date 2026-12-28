/**
 * Measure the usable recess of a raised four-tube cartridge or a shallow
 * round socket in the corroborated artist frame. Neither correction moves
 * the contact patch, alters a printed bore diameter or removes more armor.
 */
import { drumGridRim } from '@/components/gameplay/miniatureAssets/weapons/podProfile';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import type { ILauncherOutline } from './launcherOutline';

import {
  launcherLiftLimit,
  plainLauncherPair,
  type IPair,
} from './launcherClearance';

const EPS = 1e-5;

/** Peak is the highest retained surface on either mesh within a footprint,
 * measured from the lip back to the supporting armor. */
export function drumRecess(
  pair: IPair,
  peak: (footprint: ILauncherOutline) => number | undefined,
): IPair | undefined {
  const plain = plainLauncherPair(pair);
  const { studio: a, board: b } = pair;
  if (!plain || a.kind !== b.kind || plain.wells.some((w) => w.extension))
    return;
  const { face, wells } = plain;

  const reach = Math.min(plain.studioReach, plain.boardReach);
  const { outline } = face;
  if (a.kind === 'wells' && !a.launcherLift && !b.launcherLift) {
    const rim = drumGridRim(face);
    if (!rim) return;
    const shoulder = peak(face);
    if (shoulder === undefined || Math.abs(shoulder) > EPS) return;
    const inner = peak({ ...face, outline: rim });
    if (inner === undefined) return;
    const shieldClearance = -inner - 2 * EPS;
    if (!(shieldClearance > EPS && shieldClearance < reach)) return;
    const fitted = { ...face, shieldClearance };
    return { studio: { ...a, face: fitted }, board: { ...b, face: fitted } };
  }

  if (
    a.kind !== 'shell' ||
    !a.launcherLift ||
    a.launcherLift !== b.launcherLift ||
    wells.length !== 4 ||
    outline.length !== 8
  )
    return;
  // The four middle axes of a diamond drum each contain one mouth.
  const arms = new Set<number>();
  for (const { x, z, radius } of wells) {
    if (Math.min(Math.abs(x), Math.abs(z)) > radius / 4) return;
    arms.add(Math.abs(x) > Math.abs(z) ? Math.sign(x) : 2 * Math.sign(z));
  }
  if (arms.size !== 4 || arms.has(0)) return;
  const top = peak(face);
  if (top === undefined || top > 0 || top < -3 * EPS) return;
  // The lip-only fit leaves virtually no room for the underside of a
  // sleeve. Reserve half the allowed travel for that relief, and reject
  // the correction if it would exceed the original total lift budget.
  const limit = launcherLiftLimit(reach, wells);
  const maxSleeveDepth = limit / 2;
  const extra = maxSleeveDepth + top + 2 * EPS;
  const launcherLift = a.launcherLift + extra;
  if (!(extra > 0 && launcherLift <= limit)) return;
  const origin = applyFrame(face.frame, [0, extra, 0]);
  const fitted = { ...face, frame: { ...face.frame, origin }, maxSleeveDepth };
  return {
    studio: { ...a, face: fitted, launcherLift },
    board: { ...b, face: fitted, launcherLift },
  };
}
