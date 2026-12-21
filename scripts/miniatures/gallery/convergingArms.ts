/**
 * A shrouded Gauss rifle and pulse gun converge over two short laser
 * sockets. Use surviving artist vertices to register each separate sleeve.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { isDeepStrictEqual } from 'node:util';
import { Vector3 } from 'three';

import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IClusterInput, IClusterFit } from './armClusters';
import type { IRemoval } from './types';

import {
  batteryArms,
  supportedArmRoots,
  type IArmStrips,
} from './armBatteryProof';
import { armBacking } from './armShaft';
import { barrelAxis, barrelFaces, type IBarrelAxis } from './barrelAxis';
import { barrelAxesAgree, pairedBarrel } from './barrels';
import { pairedRemovals } from './registration';
import { distance } from './seats';
import { barrelShells, frontFace, supported } from './stripCandidates';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';

/** Restore the actual sleeve and its tapered liner, if present. Their
 * combined triangle count alone cannot distinguish the two components. */
function parts(
  mesh: IStripMesh,
  root: IRemoval,
  height: number,
  lined: boolean,
) {
  if (
    root.kind !== 'shell' ||
    root.rear ||
    root.openings ||
    root.capTriangles ||
    root.stockPiece
  )
    return;
  const [x, , z] = root.center;
  const { shell } = frontFace(mesh, undefined, x, z, 1);
  if (shell === undefined) return;
  const { lo, hi } = mesh.shells[shell];
  const [piece] = barrelShells(
    mesh,
    [{ kind: 'shell', shell, lo, hi }],
    1,
    height,
  );
  if (!piece || (piece.insert !== undefined) !== lined) return;
  const c = supported(mesh, piece, 1, height, true);
  if (
    !c ||
    c.support === undefined ||
    distance(c.center, root.center) > 1e-5 ||
    c.reach !== root.reach ||
    c.width !== root.width ||
    c.height !== root.height ||
    !isDeepStrictEqual(barrelAxis(mesh, c, 1), root.axis)
  )
    return;
  const ids = piece.insert === undefined ? [shell] : [shell, piece.insert];
  if (
    ids.reduce((n, id) => n + mesh.shells[id].triangles.length, 0) !==
    root.removedTriangles
  )
    return;
  return ids.map((id) => [
    ...new Set(barrelFaces(mesh, { kind: 'shell', shell: id }, 1).flat()),
  ]);
}

/** The reduced mesh loses the rifle's widest edges and most of one laser
 * lip. Require every exposed vertex to match its own original component.
 * The only new vertices allowed are inside the forearm, where the artist
 * mesh was split for articulation. Require original points at both ends. */
function corresponds(
  source: Vector3[],
  reduced: Vector3[],
  project: (point: Vector3) => Vector3,
  axis: IBarrelAxis,
  lined: boolean,
  liner: boolean,
) {
  const points = source.map(project);
  const forward = new Vector3(...axis.frame.forward);
  const front = forward.dot(new Vector3(...axis.frame.origin));
  const size = Math.min(axis.width, axis.height);
  let lip = 0,
    heel = 0;
  for (const v of reduced) {
    const depth = front - v.dot(forward);
    if (!points.some((p) => p.distanceTo(v) < size * 1e-5)) {
      if (lined || depth <= axis.reach) return false;
      continue;
    }
    if (depth < (liner ? 0.3 * axis.reach : 0.16 * size)) lip++;
    if (depth > 0.85 * axis.reach) heel++;
  }
  return lip >= 3 && heel >= 3;
}

export function pairedConvergingArms(
  base: IArmStrips,
  input: IClusterInput,
): IClusterFit | undefined {
  const { geometry, status, studio, board } = input;
  if (
    !input.identified ||
    geometry.rigid ||
    geometry.configuration !== C.BIPED ||
    status.issues
  )
    return;
  for (const arm of batteryArms) {
    const guns = status.weapons.filter((w) => w.location === arm);
    if (
      guns.length !== 2 ||
      guns.some((w) => w.isRearMounted !== false) ||
      guns[0].style !== (arm === L.LEFT_ARM ? 'pulse.s3' : 'gauss.s2') ||
      guns[1].style !== 'laser.er.s2'
    )
      return;
  }
  const high = supportedArmRoots(base.high, [2, 2]);
  const low = high && supportedArmRoots(base.low, [2, 2]);
  if (!high || !low) return;
  const pairs = pairedRemovals(high, low);
  if (pairs.size !== 4) return;

  // Reduction changed the normalized span about the top of the print.
  // Both outside edges must agree before testing either weapon against it.
  const a = galleryBounds(studio),
    b = galleryBounds(board);
  const scale = b.upper.hi[0] / a.upper.hi[0];
  if (
    !(
      Math.abs(scale - 1) < 0.01 &&
      Math.abs(a.upper.lo[0] * scale - b.upper.lo[0]) < 1e-4
    )
  )
    return;
  const project = (p: Vector3) =>
    new Vector3(
      p.x * scale,
      p.y * scale,
      b.upper.hi[2] + (p.z - a.upper.hi[2]) * scale,
    );
  const raw = stripMesh(studio, G.Upper),
    reduced = stripMesh(board, G.Upper);
  const boardAxes = new Map<IRemoval, IBarrelAxis>();
  for (const side of batteryArms) {
    const [[primary, gun], [secondary, lens]] = [...pairs]
      .filter(([, r]) => r.location === side)
      .sort((x, y) => y[1].center[2] - x[1].center[2]);
    const left = side === L.LEFT_ARM;
    if (
      !gun.axis ||
      !lens.axis ||
      (left && !pairedBarrel(primary, gun)) ||
      gun.axis.reach < lens.axis.reach * 2 ||
      (left ? 1 : -1) * lens.axis.frame.forward[0] <= 0 ||
      distance(gun.axis.frame.forward, lens.axis.frame.forward) > 0.01
    )
      return;
    for (const [lo, hi] of [
      [primary, gun],
      [secondary, lens],
    ]) {
      if (left && hi === gun) continue;
      const original = hi.axis!;
      const lined = hi === gun;
      const sources = parts(raw, hi, a.height, lined),
        simplified = parts(reduced, lo, b.height, lined);
      if (!sources || !simplified) return;
      const { frame, width, height } = original;
      const measured = {
        frame: {
          ...frame,
          origin: project(new Vector3(...frame.origin)).toArray(),
        },
        width: width * scale,
        height: height * scale,
      };
      const depth = armBacking(base.high.surfaces, original);
      const reach = armBacking(base.low.surfaces, measured);
      if (
        !depth ||
        !reach ||
        Math.abs(depth - original.reach) > height * 0.001 ||
        Math.abs(reach - original.reach * scale) > height * 0.18
      )
        return;
      const axis = { ...measured, reach };
      if (
        !sources.every((part, i) =>
          corresponds(part, simplified[i], project, axis, lined, i === 1),
        )
      )
        return;
      if (lined) {
        if (
          !lo.axis ||
          distance(lo.axis.frame.forward, frame.forward) > 0.02 ||
          distance(lo.axis.frame.origin, axis.frame.origin) > height * 0.08 ||
          Math.abs(lo.axis.reach - reach) > height * 0.02
        )
          return;
      } else if (lo.axis && !barrelAxesAgree(axis, lo.axis)) return;
      boardAxes.set(lo, axis);
    }
  }
  return { ...base, boardAxes };
}
