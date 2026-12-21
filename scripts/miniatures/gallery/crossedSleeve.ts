/**
 * A fused forearm barrel angled back toward the center of the chassis.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ITrimBox } from '../mounts/trimTypes';
import type { IStripMesh } from './stripMesh';

import { barrelAxis, type IBarrelAxis } from './barrelAxis';
import { profile } from './stripArmBore';
import {
  clearTrimBox,
  frontFace,
  sliceHardware,
  supported,
} from './stripCandidates';

export function reachesInward(axis: IBarrelAxis, side: number): boolean {
  const {
    frame: { forward },
    height,
    width,
    reach,
  } = axis;
  return (
    forward[0] * side < -0.2 &&
    forward[1] > 0.9 &&
    Math.abs(forward[2]) < 0.08 &&
    Math.min(height, width) > 0.8 * Math.max(height, width) &&
    reach > 2 * Math.max(height, width) &&
    reach < 3 * Math.min(height, width)
  );
}

/** The entire upper body is a single shell. Isolate the projecting sleeve
 * before making the inclined cut, which would also cross the cockpit if
 * extended through the whole shell. Keep the same cap and contact checks. */
export function crossedSleeve(
  mesh: IStripMesh,
  floor: number,
  height: number,
  side: number,
  studio: boolean,
):
  | { shell: IStripMesh['shells'][number]; axis: IBarrelAxis; box: ITrimBox }
  | undefined {
  const tip = mesh.shells.reduce((d, s) => Math.max(d, s.hi[1]), -Infinity);
  if (tip < 0.4 * height) return;
  const depth = tip - 0.21 * height;
  const eligible = new Uint8Array(mesh.shells.length).fill(1);
  const layer = sliceHardware(mesh, depth, 1, eligible);
  // A short nose can cross this plane independently of the long barrel.
  const extended = layer.filter((p) => p.hi[1] - depth > 0.15 * height);
  if (extended.length !== 1) return;
  const [p] = extended;
  const shell = mesh.shells[p.shell];
  const inside = side > 0 ? p.lo[0] : -p.hi[0];
  if (
    p.protected ||
    !clearTrimBox(p, layer) ||
    shell.lo[0] >= 0 ||
    shell.hi[0] <= 0 ||
    inside < 0.1 * height ||
    p.lo[2] < floor + 0.55 * height ||
    p.hi[2] > floor + 0.85 * height
  )
    return;
  // The sleeve grows directly from a deeper elbow. Its narrow collar has
  // no surrounding plate, so require continuity with that elbow instead.
  const rear = sliceHardware(mesh, depth - 0.07 * height, 1, eligible).filter(
    (s) => s.shell === p.shell && s.hi[1] === tip,
  );
  if (
    rear.length !== 1 ||
    rear[0].protected ||
    rear[0].lo[0] * rear[0].hi[0] <= 0 ||
    rear[0].ring.hi[2] - rear[0].ring.lo[2] <
      1.25 * (p.ring.hi[2] - p.ring.lo[2])
  )
    return;
  const c = supported(mesh, { ...p, kind: 'trim' }, 1, height, true);
  if (!c) return;
  const axis = barrelAxis(mesh, c, 1);
  if (!axis || !reachesInward(axis, side)) return;
  const { width, height: diameter, frame } = axis;
  const size = Math.max(width, diameter);
  if (
    size < height * 0.075 ||
    size > height * 0.11 ||
    frontFace(mesh, undefined, frame.origin[0], frame.origin[2], 1).shell !==
      p.shell
  )
    return;
  const { center, rim } = profile(mesh, c, axis);
  if (
    !(center > 0.05 && center < 0.3) ||
    rim.filter((d) => d < center - 0.02).length < (studio ? 8 : 7)
  )
    return;
  const pad = size / 4;
  return {
    shell,
    axis,
    box: {
      lo: [p.lo[0] - pad, depth - 2 * pad, p.lo[2] - pad],
      hi: [p.hi[0] + pad, p.hi[1] + pad, p.hi[2] + pad],
    },
  };
}
