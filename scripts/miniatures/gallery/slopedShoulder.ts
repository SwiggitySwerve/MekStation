/**
 * A vertical launcher can span the flat chest and its sloping shoulder.
 * Measure the armor behind the lip without tilting the firing plane.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { rimClearance } from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ISeatView } from './seatProjection';
import type { IRemoval } from './types';

/** Only a detached tall rack with complete armor across the opening can
 * bridge a setback. A missing ray or a step anywhere breaks the fit. */
export function slopedShoulderDepth(
  view: ISeatView,
  seat: ISeatHardpoint,
  { face, kind, reach, rear }: IRemoval,
): number | undefined {
  if (
    !face ||
    kind !== 'shell' ||
    rear ||
    !reach ||
    face.ramp ||
    face.projected ||
    face.wells?.some((w) => w.extension) ||
    (seat.location !== L.LEFT_TORSO && seat.location !== L.RIGHT_TORSO)
  )
    return;
  const { width, height, outline } = face;
  const pitch = 1 / view.density;
  if (height < 2 * width || width < 4 * pitch || reach >= width) return;
  const local = invertFrame(face.frame);
  const center = view.visible.get(seat.location)?.find((p) => {
    const [x, , z] = applyFrame(local, p.at);
    return Math.abs(x) <= pitch / 2 && Math.abs(z) <= pitch / 2;
  });
  if (!center) return;
  const [x0, , z0] = applyFrame(local, center.at);
  const sample = (i: number, j: number) => {
    const p = view.samples[center.pixel + i - j * view.width];
    if (!p || p.group !== seat.group || p.section !== seat.section) return;
    const [x, y, z] = applyFrame(local, p.at);
    if (
      Math.abs(x - x0 - i * pitch) > pitch / 8 ||
      Math.abs(z - z0 - j * pitch) > pitch / 8
    )
      return;
    return -y;
  };

  // The upper quarter must lie on a single plane. Extrapolate its
  // intersection with the measured flat lower socket, then check every
  // interior ray against both planes. Stop at a 45-degree shoulder.
  const start = Math.ceil((height / 4 - z0) / pitch);
  const end = Math.floor((height / 2 - z0) / pitch);
  const a = sample(0, start),
    b = sample(0, end);
  if (a === undefined || b === undefined || b <= a || end <= start) return;
  const grade = (b - a) / ((end - start) * pitch);
  const bend = z0 + start * pitch - (a - reach) / grade;
  if (grade > 1 + 1e-5 || bend < 0 || bend > height / 4) return;
  const depth = (z: number) => reach + Math.max(0, z - bend) * grade;
  const cols = Math.ceil(width / (2 * pitch)),
    rows = Math.ceil(height / (2 * pitch));
  for (let j = -rows; j <= rows; j++) {
    const z = z0 + j * pitch;
    for (let i = -cols; i <= cols; i++) {
      if (!rimClearance(outline, x0 + i * pitch, z)) continue;
      const measured = sample(i, j);
      if (measured === undefined || Math.abs(measured - depth(z)) > pitch / 8)
        return;
    }
  }
  return depth(height / 2);
}
