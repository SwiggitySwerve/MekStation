/**
 * Estimate a shared plug on the closed end of a hanging weapon arm.
 * The opposite sleeve bank identifies the asymmetric pose. Its measured
 * sockets do not establish any removals or bores on this blank forearm.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Box3, Vector3 } from 'three';

import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { fitShoulderBrackets } from './shoulderBrackets';

import { seatScene } from './seatProjection';
import {
  distance,
  makeSeat,
  patches,
  seatContact,
  type IChoice,
} from './seats';

type Input = Parameters<typeof fitShoulderBrackets>[0];

function blankArm({ paired, seats, stock, geometry, cuts }: Input) {
  if (
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    geometry.sections.includes(S.RIGHT_HAND) ||
    paired.some((r) => r.location === L.RIGHT_ARM)
  )
    return;
  const sleeves = paired.filter((r) => r.location === L.LEFT_ARM);
  if (
    sleeves.length !== 3 ||
    !sleeves.some((r) => r.stockSocketOrder === 1) ||
    sleeves.some((r) => r.rear || !r.axis || r.kind !== 'shell')
  )
    return;
  const right = seats.filter((s) => s.location === L.RIGHT_ARM);
  const [seat] = right;
  if (
    right.length !== 1 ||
    seat.facing !== HardpointFacing.FRONT ||
    seat.podFace ||
    seat.barrelFit ||
    seat.emptyCover ||
    seat.saddle ||
    seat.weaponLayouts
  )
    return;
  const guns = stock.filter(
    (m) => m.location === L.RIGHT_ARM && weaponModuleStyle(m),
  );
  if (guns.length !== 2 || guns.some((m) => m.isRearMounted !== false)) return;
  const elbows = cuts.filter((c) => c.section === S.RIGHT_FOREARM);
  if (elbows.length !== 1 || elbows[0].plane.normal[2] !== -1) return;
  return { seat, elbow: elbows[0].plane.point[2] };
}

export function fitArmPlug(input: Input): readonly ISeatHardpoint[] {
  const { surfaces, geometry, cuts, seats, reference } = input;
  const match = blankArm(input);
  if (!match) return seats;
  const { seat, elbow } = match;
  const prior = reference?.find((s) => s.id === seat.id);
  if (reference && prior?.section !== S.RIGHT_FOREARM) return seats;
  const scene = seatScene(surfaces, geometry, cuts);
  if (!scene) return seats;
  const unit = scene.height / 50;
  const forearm = scene
    .view(false)
    .visible.get(L.RIGHT_ARM)
    ?.filter((p) => p.section === S.RIGHT_FOREARM);
  if (!forearm?.length) return seats;

  // Aim from the center of the visible elbow band toward the forward
  // extremity. A raised arm or an obscured elbow has no reliable axis.
  const band = new Box3();
  let wrist = forearm[0];
  for (const sample of forearm) {
    if (sample.at[2] > elbow - 2 * unit)
      band.expandByPoint(new Vector3(...sample.at));
    if (sample.at[1] > wrist.at[1]) wrist = sample;
  }
  if (band.isEmpty() || band.max.x - band.min.x < 3 * unit) return seats;
  const aim = new Vector3(...wrist.at).sub(band.getCenter(new Vector3()));
  if (aim.x <= 0 || aim.y < 5 * unit || aim.z > -5 * unit) return seats;
  aim.normalize();
  if (prior && aim.distanceTo(new Vector3(...prior.anchor.rest.forward)) > 0.08)
    return seats;

  // Look directly along the sleeve. The nearest facing surface belongs
  // to its end cap. Reuse studio orientation, but remeasure board depth.
  const view = prior
    ? scene.along(prior.anchor.rest)
    : scene.view(false, Math.atan2(aim.x, aim.y), Math.asin(aim.z));
  const neighbors = seats.filter((s) => s !== seat);
  let best: IChoice | undefined;
  let top = -Infinity;
  const target = prior && seatContact(prior);
  for (const choice of patches(
    view,
    scene,
    L.RIGHT_ARM,
    [],
    neighbors,
    prior,
  )) {
    const { sample } = choice;
    if (
      sample.section !== S.RIGHT_FOREARM ||
      sample.incidence < 0.9 ||
      distance(sample.at, wrist.at) > 2 * unit
    )
      continue;
    const offset = target ? distance(sample.at, target) : 0;
    if (offset > unit / 2) continue;
    const score = view.depth[sample.pixel] - offset;
    if (score > top) {
      top = score;
      best = choice;
    }
  }
  if (!best) return seats;
  const plug = makeSeat(
    { ...best, scale: prior?.anchor.rest.scale ?? unit },
    seat.id,
  );
  return seats.map((s) => (s === seat ? plug : s));
}
