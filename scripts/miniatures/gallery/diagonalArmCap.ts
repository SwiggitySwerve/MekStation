/**
 * A large conical collar and a short second gun share one diagonal cap.
 * The taper overlaps its neighbor at the heel. Measure the exposed shaft
 * between muzzle and collar so neither replacement has to leave its bore.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import type { IArmStrips } from './armBatteryProof';
import type { IClusterFit } from './armClusters';
import type { ICandidate } from './stripCandidates';
import type { IStripMesh } from './stripMesh';
import type { IRemoval, IStripResult } from './types';

import {
  barrelFaces,
  boreProbe,
  seatedBarrel,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { sleeve } from './lightCannons';
import { offsetContact } from './offsetBarrel';
import { galleryBounds, stripMesh } from './stripMesh';
import { ShellContacts } from './stripSupports';

function taperedGun(mesh: IStripMesh, part: ICandidate, studio: boolean) {
  const faces = barrelFaces(mesh, part, 1);
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const at = (t: number) => part.hi[1] - part.reach * t;
  const ring = (t: number) => section(faces, y, at(t), x, z);
  const muzzle = ring(0.1),
    shaft = ring(0.65),
    collar = ring(0.82);
  if (!muzzle || !shaft || !collar) return;
  const { width, height } = shaft;
  if (
    !(
      muzzle.width > 0.65 * width &&
      muzzle.width < 0.85 * width &&
      Math.abs(width - height) < width * 0.06 &&
      Math.abs(collar.width - collar.height) < width * 0.04 &&
      collar.width > width * 1.4 &&
      collar.width < width * 1.65 &&
      Math.hypot(shaft.x - muzzle.x, shaft.z - muzzle.z) < width * 0.08
    )
  )
    return;
  const nose = new Vector3(muzzle.x, at(0.1), muzzle.z);
  const heel = new Vector3(collar.x, at(0.82), collar.z);
  const forward = nose.clone().sub(heel).normalize();
  if (forward.y < 0.9999) return;
  const up = z.projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const tip = nose
    .clone()
    .addScaledVector(forward, (part.hi[1] - nose.y) / forward.y);
  const profile = { width, height, right, forward, up, middle: nose };
  const probe = boreProbe(faces, profile, tip);
  const recess = probe(0, 0);
  if (!(recess > width * 0.12 && recess < width * 0.18)) return;
  for (const [u, v] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    // The simplified rim loses part of its circular bevel. Demand a raised
    // edge on each side of the central recess in both representations.
    const crest = Math.min(
      ...[0.16, 0.19, 0.22, 0.235, 0.25, 0.265, 0.28].map((d) =>
        probe(u * d, v * d),
      ),
    );
    if (!(crest < recess * (studio ? 0.15 : 0.4))) return;
  }
  const axis = seatedBarrel(mesh, part, faces, profile, tip);
  if (axis) return { axis, faces };
}

function observe(
  source: IStripResult['surfaces'],
  strip: IStripResult,
  studio: boolean,
) {
  const roots = strip.removals.filter((r) => r.location === L.RIGHT_ARM);
  if (roots.length !== 2) return;
  const [lower, upper] = roots.sort((a, b) => a.center[2] - b.center[2]);
  if (
    lower.axis ||
    !upper.axis ||
    !lower.reach ||
    !upper.reach ||
    lower.reach < upper.reach * 1.5 ||
    lower.width < upper.width * 1.5 ||
    lower.center[0] <= upper.center[0] ||
    Math.abs(lower.center[1] - upper.center[1]) > upper.width * 0.05
  )
    return;
  const mesh = stripMesh(source, G.Upper),
    { height } = galleryBounds(source);
  const a = sleeve(mesh, lower, height),
    b = sleeve(mesh, upper, height);
  if (
    !a ||
    !b ||
    a.support !== b.support ||
    !new ShellContacts(mesh).neighbors(a.shell).includes(b.shell)
  )
    return;
  const measured = taperedGun(mesh, a, studio);
  if (
    !measured ||
    Math.abs(measured.axis.width - upper.axis.width) > 0.08 * upper.axis.width
  )
    return;
  return {
    mesh,
    lower: { root: lower, part: a, ...measured },
    upper: {
      root: upper,
      part: b,
      axis: upper.axis,
      faces: barrelFaces(mesh, b, 1),
    },
  };
}

/** The opposite underslung lens must already have passed its separate
 * source and roster checks. An uncertain pair leaves those edits alone. */
export function diagonalArmCap(
  base: IArmStrips,
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
): IClusterFit | undefined {
  const high = observe(studio, base.high, true);
  const low = high && observe(board, base.low, false);
  if (!low || !high) return;
  const scale = low.lower.part.hi[1] / high.lower.part.hi[1];
  if (Math.abs(scale - 1) > 0.01) return;
  const boardAxes = new Map<IRemoval, IBarrelAxis>();
  for (const key of ['lower', 'upper'] as const) {
    const h = high[key],
      l = low[key];
    if (Math.abs(l.part.hi[1] - h.part.hi[1] * scale) > h.axis.width * 0.001)
      return;
    const axis = offsetContact(low.mesh, l.part, l.faces, h.axis, scale);
    if (!axis || !barrelAxesAgree(axis, l.axis)) return;
    boardAxes.set(l.root, axis);
  }
  const removals = base.high.removals.map((r) =>
    r === high.lower.root ? { ...r, axis: high.lower.axis } : r,
  );
  return { high: { ...base.high, removals }, low: base.low, boardAxes };
}
