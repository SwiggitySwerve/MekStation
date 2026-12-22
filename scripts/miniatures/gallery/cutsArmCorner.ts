/**
 * A forearm and wrist can each close alone, but open when both are lost.
 * Rehearse the actual damage cascade before changing either wall.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import {
  SectionCutMode as Mode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { retainsStump } from './cutsNested';
import { openSeamOnly } from './cutsSeams';
import { closedCascade } from './verifySections';

type Body = readonly IMiniatureSurface[];

export function retryArmCorner(
  body: Body,
  torso: ISectionCut,
  arm: ISectionCut,
  forearm: ISectionCut,
  hand: ISectionCut,
  check: (cut: ISectionCut) => readonly string[],
): ISectionCut[] | undefined {
  const sign = arm.plane.normal[0];
  const axis = forearm.plane.normal[2] === -1 ? 2 : 1;
  const direction = axis === 2 ? -1 : 1;
  const box = forearm.bounds;
  const wrist = hand.bounds;
  const span = direction * (hand.plane.point[axis] - forearm.plane.point[axis]);
  if (
    Math.abs(sign) !== 1 ||
    !box ||
    !wrist ||
    span <= 0 ||
    [forearm, hand].some(
      (c) =>
        c.mode !== Mode.CLIP_AND_CAP ||
        !c.clipBounds ||
        c.plane.normal[axis] !== direction ||
        c.group !== G.Upper,
    ) ||
    box.lo.some((v, i) => v !== wrist.lo[i] || box.hi[i] !== wrist.hi[i]) ||
    [hand, arm, torso].some((c) => c.group !== G.Upper || check(c).length)
  )
    return;
  const side = sign < 0 ? 'hi' : 'lo';
  const width = box.hi[0] - box.lo[0];
  const inset = (c: ISectionCut, delta: number): ISectionCut => {
    const edge: [number, number, number] = [...box[side]];
    edge[0] += sign * delta;
    return { ...c, bounds: { ...box, [side]: edge } };
  };
  const closed = (elbow: ISectionCut, palm: ISectionCut) => {
    const row = [torso, arm, elbow, palm];
    return (
      retainsStump(body, elbow, [palm]) &&
      [elbow, arm, torso].every((c) => closedCascade(body, row, c))
    );
  };
  if (!check(forearm).length) {
    if (closedCascade(body, [forearm, hand], forearm)) return;
    // The hand can re-cut the newly capped inner wall. Inset only the
    // hand by less than 0.025% of the wrist's measured width.
    const candidate = inset(hand, width / 4096);
    if (!check(candidate).length && closed(forearm, candidate))
      return [arm, forearm, candidate];
    return;
  }

  // A shoulder that moved toward the torso leaves clearance for an elbow
  // corner that meets two openings. Stay strictly between those walls and
  // preserve at least nine tenths of the original joint spacing.
  const gap = sign * (box[side][0] - arm.plane.point[0]);
  if (
    arm.mode !== Mode.CLIP_AND_CAP ||
    arm.bounds ||
    gap <= 0 ||
    gap > Math.min(span, width) / 10 ||
    !openSeamOnly(forearm, check)
  )
    return;
  for (const fraction of [0.25, 0.5, 0.75]) {
    const shift = gap * fraction;
    const point: [number, number, number] = [...forearm.plane.point];
    point[axis] -= direction * shift;
    const trial = {
      ...inset(forearm, -shift),
      plane: { ...forearm.plane, point },
    };
    if (
      !check(trial).length &&
      closed(trial, hand) &&
      retainsStump(body, arm, [trial, hand])
    )
      return [arm, trial, hand];
  }
}
