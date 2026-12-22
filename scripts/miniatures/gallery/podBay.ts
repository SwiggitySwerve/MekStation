/**
 * Measure spare armor inside a launcher housing, in the fitted seat frame.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { podBounds } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';

import type { ISeatScene } from './seatProjection';

import { HEEL_INSET } from './seats';

/** A larger rack may grow vertically on a flat panel left behind by the
 * artist insert. Keep one raster sample of clear armor on all four sides.
 * A missing pixel, a step, or another owner limits both sides equally. */
export function measurePodBay(
  fitted: ISeatHardpoint,
  seats: readonly ISeatHardpoint[],
  scene: ISeatScene,
): ISeatHardpoint {
  const { podFace, location, section, facing, group } = fitted;
  const profile = podFace?.profile;
  if (
    !podFace ||
    !profile?.wells ||
    'ramp' in profile ||
    !isArmLocation(location) ||
    seats.some(
      (s) =>
        s.id !== fitted.id && s.location === location && s.facing === facing,
    )
  )
    return fitted;
  const { width, height, left, bottom } = podBounds(profile.outline);
  if (width <= height) return fitted;

  const rest = fitted.anchor.rest;
  const view = scene.along(rest, true);
  const inverse = invertFrame(rest);
  const pitch = 1 / (rest.scale * view.density);
  // A failed sample can hide an edge half a pixel closer than its center.
  const margin = 1.5 * pitch;
  const cx = left + width / 2,
    cz = bottom + height / 2;
  const center = view.visible.get(location)?.find((p) => {
    if (p.group !== group || p.section !== section) return false;
    const [x, , z] = applyFrame(inverse, p.at);
    return Math.abs(x - cx) <= pitch && Math.abs(z - cz) <= pitch;
  });
  if (!center) return fitted;

  const [x0, , z0] = applyFrame(inverse, center.at);
  const radius = Math.ceil(width / (2 * pitch)) + 3;
  let half = width / 2;
  for (let j = -radius; j <= radius; j++) {
    const z = z0 - j * pitch;
    const limit = Math.abs(z - cz) - margin;
    if (limit >= half) continue;
    for (let i = -radius; i <= radius; i++) {
      const x = x0 + i * pitch;
      if (Math.abs(x - cx) > width / 2 + margin) continue;
      const p = view.samples[center.pixel + i + j * view.width];
      if (
        p &&
        p.group === group &&
        p.section === section &&
        p.incidence > 0.995
      ) {
        const [u, depth, v] = applyFrame(inverse, p.at);
        if (Math.hypot(u - x, v - z, depth - HEEL_INSET) < pitch / 8) continue;
      }
      half = limit;
      if (2 * half <= height + 2 * pitch) return fitted;
      break;
    }
  }
  if (2 * half <= height + 2 * pitch) return fitted;
  return {
    ...fitted,
    podFace: { ...podFace, profile: { ...profile, bayHeight: 2 * half } },
  };
}
