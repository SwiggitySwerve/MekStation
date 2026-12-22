/**
 * A tilted twin carrier can expose a third patch of armor between its
 * plates. Keep a stock gun there on its own seat, never inside a rack.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  HardpointFacing,
  SectionCutMode,
  type ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { podBounds } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { ISeatScene } from './seatProjection';

import { distance, makeSeat, patches, type IChoice } from './seats';

function between(
  scene: ISeatScene,
  seats: readonly ISeatHardpoint[],
  a: ISeatHardpoint,
  b: ISeatHardpoint,
) {
  // The carrier is rolled. A world-axis box would put the gun over an
  // outer row of tubes. Measure the free strip in the actual lip plane.
  const ref = a.anchor.rest;
  const local = invertFrame({ ...ref, scale: 1 });
  const box = (seat: ISeatHardpoint) => {
    const pod = seat.podFace!;
    return podBounds(
      pod.profile!.outline.map(([x, z]) => {
        const [u, , v] = applyFrame(
          local,
          applyFrame(seat.anchor.rest, [x, pod.front, z]),
        );
        return [u, v] as const;
      }),
    );
  };
  const left = box(a),
    right = box(b);
  const gap = right.left - left.right;
  if (gap <= 0 || gap > Math.min(left.width, right.width)) return;
  const mid = (left.right + right.left) / 2,
    z = (left.top + left.bottom + right.top + right.bottom) / 4;
  const view = scene.along(ref, true);
  let best: IChoice | undefined,
    score = Infinity;
  for (const choice of patches(view, scene, a.location, [], seats)) {
    if (choice.sample.section !== a.section || choice.sample.group !== a.group)
      continue;
    const [u, , v] = applyFrame(local, choice.sample.at);
    const offset = Math.hypot(u - mid, v - z);
    if (offset > gap / 4) continue;
    const cost = offset - choice.scale * 0.8;
    if (cost < score) {
      score = cost;
      best = choice;
    }
  }
  return best;
}

export function fitCarrierSeats(
  scene: ISeatScene,
  seats: ISeatHardpoint[],
  stock: readonly IMiniatureMount[],
): ISeatHardpoint[] {
  if (!scene.geometry.rigid || scene.geometry.configuration !== C.QUAD)
    return seats;
  const result = seats.slice();
  for (const location of [L.LEFT_TORSO, L.RIGHT_TORSO]) {
    const pair = seats.filter(
      (s) => s.location === location && s.facing === HardpointFacing.FRONT,
    );
    if (pair.length !== 2 || pair.some((s) => !s.podFace?.profile?.wells))
      return seats;
    const [first, second] = pair;
    const a = first.anchor.rest,
      b = second.anchor.rest;
    if (
      first.section !== second.section ||
      distance(a.forward, b.forward) > 0.002 ||
      distance(a.up, b.up) > 0.002 ||
      !scene.cuts.some(
        (c) =>
          c.section === first.section &&
          c.mode === SectionCutMode.REMOVE_SHELLS,
      )
    )
      return seats;
    // A single replacement uses the inner plate on both sides. Keep
    // the primary and secondary identifiers stable across mesh levels.
    if (Math.abs(a.origin[0]) > Math.abs(b.origin[0])) {
      for (const [seat, slot] of [
        [first, second],
        [second, first],
      ])
        result[seats.indexOf(slot)] = {
          ...seat,
          id: slot.id,
          anchor: { ...seat.anchor, seatId: slot.id },
        };
    }
    const gun = stock
      .filter((m) => m.location === location && !m.isRearMounted)
      .map(weaponModuleStyle)
      .filter((style) => style && !isLauncherStyle(style));
    if (gun.length !== 1) continue;
    const choice =
      a.origin[0] < b.origin[0]
        ? between(scene, result, first, second)
        : between(scene, result, second, first);
    if (choice) result.push(makeSeat(choice, first.id + '-3'));
  }
  return result;
}
