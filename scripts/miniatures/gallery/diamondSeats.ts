/**
 * A shoulder cassette, individual sleeves and an unverified array
 * controller need separate seats even when their printed bases intersect.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import type { ISeatScene } from './seatProjection';
import type { IRemoval } from './types';

import { arraySeat } from './quadArrays';
import { makeSeat, patches, type IChoice } from './seats';

export function seatTorsoArray(
  scene: ISeatScene,
  roots: readonly IRemoval[],
  seat: ISeatHardpoint,
  result: ISeatHardpoint[],
  reference: readonly ISeatHardpoint[],
): boolean {
  if (scene.geometry.rigid || roots.some((r) => r.rear)) return false;
  const stacked =
    roots.length === 3 && roots.every((r) => r.stackedGun && r.axis);
  const guns = stacked
    ? [...roots].sort((a, b) => b.center[2] - a.center[2])
    : roots.filter((r) => r.axis && r.sleeveWells === 4);
  const rack = roots.find((r) => r.face?.wells?.length === 6);
  if (
    (!stacked && guns.length !== 4) ||
    roots.length !== guns.length + Number(!!rack)
  )
    return false;
  const ordered = rack ? [rack, ...guns] : guns;
  const mounted: ISeatHardpoint[] = [];
  for (const [i, root] of ordered.entries()) {
    const view = scene.along((root.axis ?? root.face)!.frame, true);
    const own = arraySeat(
      scene,
      view,
      root,
      i ? seat.id + '-' + (i + 1) : seat.id,
    );
    if (!own) return false;
    mounted.push(own);
  }
  const spare = spareArraySeat(scene, guns, seat, result, mounted, reference);
  if (!spare) return false;
  result[result.indexOf(seat)] = mounted[0];
  result.push(...mounted.slice(1), spare);
  return true;
}

function spareArraySeat(
  scene: ISeatScene,
  guns: readonly IRemoval[],
  seat: ISeatHardpoint,
  result: readonly ISeatHardpoint[],
  mounted: readonly ISeatHardpoint[],
  reference: readonly ISeatHardpoint[],
): ISeatHardpoint | undefined {
  // No separate receiver is printed. Give the controller a visible spare
  // above its own array, capped at a single gun's plug size. Its unresolved
  // removal stays in the report, with no inferred bore on the spare.
  const spare = seat.id + '-' + (mounted.length + 1);
  const width = Math.min(...guns.map((g) => g.width));
  const middle = guns.reduce((x, g) => x + g.center[0], 0) / guns.length;
  const top = Math.max(...guns.map((g) => g.center[2]));
  let best: IChoice | undefined;
  for (const p of patches(
    scene.view(false),
    scene,
    seat.location,
    [],
    [...result.filter((s) => s !== seat), ...mounted],
    reference.find((s) => s.id === spare),
  )) {
    const [x, , z] = p.sample.at;
    const distance = Math.hypot(x - middle, z - top - 3 * width);
    if (z <= top + width || distance > 3 * width) continue;
    const score = p.score - distance / width;
    if (!best || score > best.score)
      best = { ...p, score, scale: Math.min(p.scale, width * 0.4) };
  }
  if (best) return makeSeat(best, spare);
}
