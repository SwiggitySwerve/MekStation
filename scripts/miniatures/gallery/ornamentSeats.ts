/**
 * A tall banner staff or radar beam can outscore the armor below it.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatScene, ISeatView } from './seatProjection';
import type { IChoice } from './seats';
import type { IRemoval } from './types';

/** Only reconsider unmarked side contacts high above a forward cockpit
 * and near the yaw axis. Require a forward-facing panel near visor height
 * on the same flank. Keep the original when the panel is hidden. */
export function belowRoofFixture(
  winner: IChoice,
  scene: ISeatScene,
  removals: readonly IRemoval[],
  alternatives: () => Iterable<IChoice>,
): IChoice {
  const {
    at: [x, y, z],
    location,
    group,
    section,
  } = winner.sample;
  const { geometry, height, bottom } = scene;
  const unit = height / 50;
  if (
    geometry.rigid ||
    (location !== L.LEFT_TORSO && location !== L.RIGHT_TORSO) ||
    Math.abs(y) > unit ||
    removals.some((r) => r.location === location && !r.rear)
  )
    return winner;
  const head = scene.cuts.find(
    (c) => c.section === S.HEAD && c.group === group && c.plane.normal[1] === 1,
  );
  if (!head?.bounds || z <= head.bounds.hi[2]) return winner;
  const visor = bottom + (height * geometry.cockpit[2]) / 100;
  let best: IChoice | undefined;
  for (const choice of alternatives()) {
    const { at, incidence } = choice.sample;
    if (
      choice.sample.section === section &&
      choice.sample.group === group &&
      Math.abs(at[2] - visor) <= unit &&
      Math.abs(at[0] - x) <= 3 * unit &&
      at[1] >= y + 2 * unit &&
      incidence >= 0.9 &&
      (!best || choice.score > best.score)
    )
      best = choice;
  }
  return best ?? winner;
}

/** A forward-reaching welded arm can hide the shoulder behind it, leaving
 * only a thin backpack rail visible from straight ahead. Keep the original
 * yaw and look over the elbow at a shallow pitch. The whole plug must fit
 * outside the center wall, with its heel behind the shoulder cut. */
export function aheadOfRail(
  winner: IChoice,
  scene: ISeatScene,
  radius: number,
  alternatives: (view: ISeatView) => Iterable<IChoice>,
): IChoice {
  const { section, group, at } = winner.sample;
  if (
    scene.geometry.rigid ||
    at[1] >= -radius * winner.scale ||
    (section !== S.LEFT_TORSO && section !== S.RIGHT_TORSO)
  )
    return winner;
  const left = section === S.LEFT_TORSO;
  const sign = left ? -1 : 1;
  const cut = (id: S) =>
    scene.cuts.find((c) => c.section === id && c.group === group);
  const torso = cut(section);
  const arm = cut(left ? S.LEFT_UPPER_ARM : S.RIGHT_UPPER_ARM);
  if (
    !torso ||
    torso.plane.normal[0] !== sign ||
    !arm?.clipBounds ||
    !arm.bounds ||
    arm.plane.normal[1] !== 1
  )
    return winner;
  const wall = sign * torso.plane.point[0];
  const inner = sign * (left ? arm.bounds.hi[0] : arm.bounds.lo[0]);
  if (inner <= 0 || inner >= wall) return winner;
  let best: IChoice | undefined;
  for (const option of alternatives(scene.view(false, 0, Math.PI / 9))) {
    const { sample, scale } = option;
    const [x, y] = sample.at;
    if (
      sample.section === section &&
      sample.group === group &&
      sample.incidence >= 0.5 &&
      sign * x > wall + radius * scale &&
      y > 0 &&
      y + HEEL_INSET * scale < arm.plane.point[1] &&
      (!best || option.score > best.score)
    )
      best = option;
  }
  return best ?? winner;
}
