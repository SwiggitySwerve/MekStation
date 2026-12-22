/**
 * Two long, side-by-side guns may emerge below the waist on a rigid
 * shoulder casting. Keep the shared elbow and both gun collars.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import { isTrimError } from '../mounts/trimTypes';
import {
  batteryArms,
  confirmedArmStrips,
  type IArmStrips,
} from './armBatteryProof';
import {
  barrelFaces,
  boreProbe,
  roundRing,
  seatedBarrel,
  section,
} from './barrelAxis';
import { removeCandidate } from './strip';
import {
  clearTrimBox,
  frontFace,
  removalShortfall,
  sliceHardware,
  supported,
} from './stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from './stripMesh';

/** The sparse flared end can bias a fit through the overall shaft.
 * Corroborate the short gun on the board mesh using two independent
 * rings, a recessed floor and three centered cuts through its stem. */
function flaredSupport(mesh: IStripMesh, c: ICandidate) {
  const faces = barrelFaces(mesh, c, 1);
  const points = [...new Set(faces.flat())];
  const { shell, depth } = frontFace(
    mesh,
    undefined,
    c.center[0],
    c.center[2],
    1,
  );
  if (
    shell !== c.shell ||
    c.hi[1] - depth < c.width ||
    c.hi[1] - depth > 2 * c.width
  )
    return;
  const floor = points.filter((p) => Math.abs(p.y - depth) < c.width * 0.025);
  const gap = (Math.PI * 2) / 3;
  const base = roundRing(floor, gap);
  if (!base || floor.length < 4) return;
  const edge = points.filter(
    (p) =>
      c.hi[1] - p.y < c.width * 0.025 && base.distance(p) > 1.2 * base.radius,
  );
  const rim = roundRing(edge, gap);
  if (!rim || edge.length < 5 || rim.radius > 2 * base.radius) return;
  const center = (r: typeof rim, samples: Vector3[]) =>
    new Vector3(
      r.x,
      samples.reduce((sum, p) => sum + p.y, 0) / samples.length,
      r.z,
    );
  const tip = center(rim, edge),
    middle = center(base, floor);
  const forward = tip.clone().sub(middle).normalize();
  if (forward.y < 0.999) return;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const cut = (t: number) =>
    section(faces, forward, tip.dot(forward) - t * c.reach, right, up);
  const sample = cut(0.6);
  if (!sample) return;
  const { width, height } = sample;
  for (const slice of [sample, cut(0.5), cut(0.7)]) {
    if (
      !slice ||
      Math.max(
        Math.abs(slice.width - width),
        Math.abs(slice.height - height),
        Math.abs(width - height),
      ) >
        0.1 * width ||
      Math.hypot(slice.x - tip.dot(right), slice.z - tip.dot(up)) > 0.08 * width
    )
      return;
  }
  const shaft = { middle, forward, up, right, width, height };
  const bore = boreProbe(faces, shaft, tip);
  if (Math.abs(bore(0, 0) - tip.distanceTo(middle)) > 0.01 * width) return;
  return seatedBarrel(mesh, c, faces, shaft, tip);
}

function observe(
  strip: IStripResult,
  board: boolean,
): IStripResult | undefined {
  const warnings = strip.warnings.slice();
  if (strip.removals.some((r) => batteryArms.includes(r.location))) return;
  const { height } = galleryBounds(strip.surfaces);
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const edits = new StripEdits(mesh);
  const removals = [...strip.removals];
  // Probe just ahead of the waist pivot. Both isolated tubes must
  // remain well outside the body and emerge from a common arm.
  const layer = sliceHardware(
    mesh,
    0.05 * height,
    1,
    new Uint8Array(mesh.shells.length).fill(1),
  );
  for (const location of batteryArms) {
    const target = {
      location,
      rear: false,
      openings: 0,
      count: 2,
      mortar: false,
    };
    const missing = warnings.indexOf(removalShortfall(target, 0, 2));
    if (missing < 0) return;
    const sign = location === L.LEFT_ARM ? -1 : 1;
    const tips = layer
      .filter((p) => (sign * (p.lo[0] + p.hi[0])) / 2 > 0.23 * height)
      .sort((a, b) => b.hi[1] - a.hi[1]);
    if (
      tips.length !== 2 ||
      tips[0].shell !== tips[1].shell ||
      tips.some(
        (p) => p.protected || p.crossings < 6 || !clearTrimBox(p, layer),
      )
    )
      return;
    const pair: IRemoval[] = [];
    for (const p of tips) {
      const c = supported(mesh, { ...p, kind: 'trim' }, 1, height, true);
      if (
        !c ||
        c.reach < 0.2 * height ||
        c.reach < 9 * Math.max(c.width, c.height) ||
        Math.min(c.width, c.height) < 0.7 * Math.max(c.width, c.height)
      )
        return;
      const hit = frontFace(mesh, undefined, c.center[0], c.center[2], 1);
      if (
        hit.shell !== p.shell ||
        p.hi[1] - hit.depth < c.width / 2 ||
        hit.depth - c.center[1] < c.reach * 0.7
      )
        return;
      try {
        const root = removeCandidate(mesh, edits, target, c, height);
        if (!root || root.capTriangles < 1) return;
        const supportAxis =
          board && pair.length === 1 && !root.axis
            ? flaredSupport(mesh, c)
            : undefined;
        if (!root.axis && !supportAxis) return;
        pair.push(supportAxis ? { ...root, supportAxis } : root);
      } catch (error) {
        if (!isTrimError(error)) throw error;
        return;
      }
    }
    const [long, short] = pair;
    const a = long.axis!,
      b = short.axis ?? short.supportAxis!;
    const spacing = sign * (short.center[0] - long.center[0]);
    if (
      spacing < 2 * long.width ||
      spacing > 4 * long.width ||
      Math.abs(long.center[2] - short.center[2]) > long.height * 0.1 ||
      a.reach < b.reach * 1.15 ||
      a.reach > b.reach * 1.5 ||
      new Vector3(...a.frame.forward).distanceTo(
        new Vector3(...b.frame.forward),
      ) > 0.025
    )
      return;
    removals.push({ ...long, stockSocketOrder: 1 }, short);
    warnings.splice(missing, 1);
  }
  return { surfaces: edits.apply(strip.surfaces), warnings, removals };
}

export function pairedParallelArms(strip: IArmStrips): IArmStrips | undefined {
  const high = observe(strip.high, false);
  const low = high && observe(strip.low, true);
  if (high && low) return confirmedArmStrips(high, low);
}
