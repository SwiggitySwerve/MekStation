/**
 * A ridged gun jacket can lose the intervening peaks during simplification.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { pairPrint } from './pairedPrint';
import type { IRemoval, IStripResult } from './types';

import {
  barrelAxis,
  barrelFaces,
  section,
  type Face,
  type IBarrelAxis,
} from './barrelAxis';
import { pairedBarrel } from './barrels';
import { barrelShells, supported } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';

/** Locate the exact two-piece removal. The inset rail contributes to the
 * removed triangle count but cannot supply either side of the jacket. */
function original(source: IStripResult['surfaces'], root: IRemoval) {
  if (
    root.kind !== 'shell' ||
    root.rear ||
    root.openings ||
    root.twin ||
    root.stockPiece ||
    root.capTriangles ||
    !root.axis ||
    !root.reach
  )
    return;
  const { height } = galleryBounds(source);
  const mesh = stripMesh(source, G.Upper);
  const parts = mesh.shells
    .filter(
      (s) =>
        s.hi[1] === root.center[1] + root.reach! &&
        !s.triangles.some((t) => mesh.protectedFaces.has(t)),
    )
    .map(({ id, lo, hi }) => ({ kind: 'shell' as const, shell: id, lo, hi }));
  const choices = barrelShells(mesh, parts, 1, height).filter(
    (c) =>
      c.insert !== undefined &&
      mesh.shells[c.shell].triangles.length +
        mesh.shells[c.insert].triangles.length ===
        root.removedTriangles &&
      !mesh.shells[c.insert].triangles.some((t) => mesh.protectedFaces.has(t)),
  );
  if (choices.length !== 1) return;
  const c = supported(mesh, choices[0], 1, height);
  if (
    !c ||
    c.width !== root.width ||
    c.height !== root.height ||
    !isDeepStrictEqual(c.center, root.center) ||
    !isDeepStrictEqual(barrelAxis(mesh, c, 1), root.axis)
  )
    return;
  return barrelFaces(mesh, c, 1);
}

/** A complete upper ridge must span the shaft beyond the shoulder and
 * up to the muzzle bevel, following the independently measured bore. */
function ridge(faces: readonly Face[], root: IRemoval) {
  const { axis, reach, center } = root;
  if (!axis || !reach || reach < 3 * Math.max(root.width, root.height)) return;
  const t = (p: Vector3) => (p.y - center[1]) / reach;
  const shaft = [...new Set(faces.flat())].filter(
    (p) => t(p) >= 0.1 && t(p) < 0.98,
  );
  const top = shaft.reduce((z, p) => Math.max(z, p.z), -Infinity);
  const eps = axis.width * 0.001;
  const peaks = shaft.filter((p) => top - p.z < eps).sort((a, b) => a.y - b.y);
  if (peaks.length < 2) return;
  const start = peaks[0],
    end = peaks[peaks.length - 1];
  const line = end.clone().sub(start).normalize();
  if (
    t(start) > 0.2 ||
    t(end) < 0.9 ||
    line.distanceTo(new Vector3(...axis.frame.forward)) > 0.01 ||
    peaks.some((p) => p.clone().sub(start).cross(line).length() > eps)
  )
    return;
  return { start, end, top, line };
}

/** The reduced contour is a chord between two corners of a vertical flat.
 * Use its measured midpoint to reflect the surviving peak only if the
 * complete print shows both opposing peaks and exactly the same flat. */
function profile(root: IRemoval, faces: readonly Face[], detailed: boolean) {
  const crown = ridge(faces, root);
  if (!crown || !root.axis || !root.reach) return;
  const { start, top, line } = crown;
  const { width, height } = root.axis,
    eps = width * 0.001;
  const x = new Vector3(1, 0, 0),
    y = new Vector3(0, 1, 0),
    z = new Vector3(0, 0, 1);
  const rows = [];
  for (const t of [0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.65, 0.7]) {
    const depth = root.center[1] + t * root.reach;
    const contour: [number, number][] = [];
    const cut = section(faces, y, depth, x, z, contour);
    if (
      !cut ||
      Math.abs(cut.width - width) > eps ||
      Math.abs(cut.height - height) > eps
    )
      return;
    const side = cut.x - (Math.sign(root.center[0]) * cut.width) / 2;
    const edge = contour
      .filter(([u]) => Math.abs(u - side) < eps)
      .map(([, v]) => v);
    const lo = Math.min(...edge),
      hi = Math.max(...edge),
      mid = (hi + lo) / 2;
    if (
      !(hi - lo > width * 0.5 && top - hi > eps && Math.abs(cut.z - mid) < eps)
    )
      return;
    if (detailed) {
      const at = start.x + ((depth - start.y) * line.x) / line.y;
      for (const peak of [top, 2 * mid - top])
        if (!contour.some(([u, v]) => Math.hypot(u - at, v - peak) < eps))
          return;
    } else if (Math.abs(hi - lo - height) > eps) return;
    rows.push({ side, lo, hi, mid });
  }
  return { ...crown, rows };
}

export function jacketAxis(
  board: IRemoval,
  studio: IRemoval,
  low: readonly Face[],
  high: readonly Face[],
): IBarrelAxis | undefined {
  const axis = board.axis;
  if (!axis || !studio.axis || axis.height >= studio.axis.height) return;
  const a = profile(studio, high, true),
    b = a && profile(board, low, false);
  const eps = axis.width * 0.001;
  if (
    !a ||
    !b ||
    a.start.distanceTo(b.start) > eps ||
    a.end.distanceTo(b.end) > eps
  )
    return;
  const height = 2 * (b.top - b.rows[0].mid);
  if (
    Math.abs(height - studio.axis.height) > eps ||
    b.rows.some(
      ({ side, lo, hi, mid }, i) =>
        Math.abs(side - a.rows[i].side) > eps ||
        Math.abs(lo - a.rows[i].lo) > eps ||
        Math.abs(hi - a.rows[i].hi) > eps ||
        Math.abs(2 * (b.top - mid) - height) > eps,
    )
  )
    return;
  return pairedBarrel({ ...board, axis: { ...axis, height } }, studio);
}

export function pairedJacket(
  {
    identified,
    geometry,
    status,
    board,
    studio,
  }: Parameters<typeof pairPrint>[0],
  low: IRemoval,
  high: IRemoval,
): IBarrelAxis | undefined {
  if (
    !identified ||
    status.issues ||
    geometry.configuration !== C.QUAD ||
    geometry.rigid ||
    !low.axis ||
    !high.axis ||
    low.location !== high.location ||
    (low.location !== L.RIGHT_TORSO && low.location !== L.LEFT_TORSO)
  )
    return;
  const guns = status.weapons.filter((w) => w.location === low.location);
  if (
    guns.length !== 1 ||
    guns[0].isRearMounted !== false ||
    guns[0].style !== 'gauss.s2'
  )
    return;
  const a = original(studio, high),
    b = a && original(board, low);
  if (a && b) return jacketAxis(low, high, b, a);
}
