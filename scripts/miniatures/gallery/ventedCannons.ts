/**
 * A long vented brake and a raised sight displace the center of a barrel's
 * projected box. Fit the muzzle plane and the buried collar separately.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { batteryArms } from './armBatteryProof';
import { axialCounterpart } from './axialShell';
import {
  barrelFaces,
  boreProbe,
  roundRing,
  seatedBarrel,
  section,
  type IBarrelAxis,
} from './barrelAxis';
import { barrelAxesAgree, mirroredBarrelAxesAgree } from './barrels';
import { shoulderPlane } from './forearmLaserProfile';
import { sleeve, type pairedCannonArms } from './lightCannons';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import { shellWitness } from './stripShellGeometry';

const style = 'autocannon.lb-x.s1.r5';
const x = new Vector3(1, 0, 0),
  y = new Vector3(0, 1, 0),
  z = new Vector3(0, 0, 1);

function observe(
  mesh: IStripMesh,
  root: IRemoval,
  height: number,
  reference?: IBarrelAxis,
) {
  if (root.stockPiece || root.sleeveWells || root.capTriangles) return;
  const gun = sleeve(mesh, root, height);
  if (!gun) return;
  const faces = barrelFaces(mesh, gun, 1);
  const points = [...new Set(faces.flat())];
  const length = gun.hi[1] - gun.lo[1];
  const slice = (t: number) => section(faces, y, gun.lo[1] + t * length, x, z);
  const base = slice(0.3),
    nose = slice(0.96);
  if (!base || !nose || length < 5 * gun.width) return;
  // A sparse board shaft may lose its symmetry. The studio normal only
  // identifies the candidate rim. Board vertices must fit their own plane.
  const rough = reference
    ? new Vector3(...reference.frame.forward)
    : new Vector3(nose.x - base.x, 0.66 * length, nose.z - base.z).normalize();
  const end = Math.max(...points.map((p) => rough.dot(p)));
  const lip = points.filter((p) => end - rough.dot(p) < 0.018 * gun.width);
  const plane = shoulderPlane(lip, rough, 0.9 * base.width);
  if (!plane || plane.n.y < 0.95) return;
  const { n: forward, d } = plane;
  const up = z.clone().projectOnPlane(forward).normalize(),
    right = forward.clone().cross(up);
  const project = (p: Vector3) => new Vector3(p.dot(right), 0, p.dot(up));
  const start = Math.min(...points.map((p) => p.dot(forward)));
  const rear = points.filter((p) => p.dot(forward) - start < 0.002 * gun.width);
  const heel = roundRing(rear.map(project), Math.PI * 0.75);
  if (!heel) return;
  const rim = lip.map(project);
  const outer = (p: Vector3) => heel.distance(p) > 0.52 * heel.radius;
  const circle = roundRing(rim.filter(outer), Math.PI * 0.75);
  if (!circle) return;
  const width = 2 * circle.radius;
  const offset = (p: { x: number; z: number }) =>
    Math.hypot(p.x - circle.x, p.z - circle.z);
  if (
    offset(heel) > 0.01 * width ||
    heel.radius < 0.7 * width ||
    heel.radius > 0.9 * width
  )
    return;
  // Require the shaft to stay centered between the two rings, including
  // across the stepped transition behind the vented muzzle.
  for (const t of [0.28, 0.46, 0.67, 0.75]) {
    const cross = section(faces, forward, start + t * (d - start), right, up);
    if (
      !cross ||
      offset(cross) > 0.05 * width ||
      Math.min(cross.width, cross.height) < 0.85 * width ||
      Math.max(cross.width, cross.height) > 1.3 * width
    )
      return;
  }
  const middle = forward
    .clone()
    .multiplyScalar(d)
    .addScaledVector(right, circle.x)
    .addScaledVector(up, circle.z);
  const shaft = { forward, up, right, middle, width, height: width };
  const probe = boreProbe(faces, shaft, middle);
  const depth = probe(0, 0);
  if (!(depth > 0.2 * width && depth < 0.3 * width)) return;
  if (!reference) {
    const aperture = roundRing(
      rim.filter((p) => !outer(p)),
      Math.PI / 2,
    );
    if (
      !aperture ||
      offset(aperture) > 0.01 * width ||
      aperture.radius < 0.3 * width ||
      aperture.radius > 0.4 * width
    )
      return;
    for (const [dx, dz] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ]) {
      if (
        Math.abs(probe(dx * 0.2, dz * 0.2) - depth) > 0.01 * width ||
        Math.abs(probe(dx * 0.42, dz * 0.42)) > 0.01 * width
      )
        return;
    }
  }
  const observed = seatedBarrel(mesh, gun, faces, shaft, middle);
  const prior = root.axis ?? root.supportAxis;
  if (!observed || (prior && !barrelAxesAgree(prior, observed))) return;
  const part = mesh.shells[gun.shell];
  if (part.triangles.some((t) => mesh.protectedFaces.has(t))) return;
  if (!reference) return { part, axis: observed };
  if (!barrelAxesAgree(reference, observed)) return;
  // Keep one measured mouth, but ray-cast each backing independently.
  const tip = new Vector3(...reference.frame.origin);
  const aim = new Vector3(...reference.frame.forward),
    vertical = new Vector3(...reference.frame.up);
  const axis = seatedBarrel(
    mesh,
    gun,
    faces,
    {
      middle: tip,
      forward: aim,
      up: vertical,
      right: aim.clone().cross(vertical),
      width: reference.width,
      height: reference.height,
    },
    tip,
  );
  if (axis && barrelAxesAgree(axis, observed)) return { part, axis };
}

export function pairedVentedCannons(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  geometry: Pick<IGalleryGeometry, 'configuration' | 'rigid'>,
  status: Pick<ReturnType<typeof rosterStatus>, 'weapons' | 'issues'>,
): ReturnType<typeof pairedCannonArms> {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  for (const arm of batteryArms) {
    const guns = status.weapons.filter((w) => w.location === arm);
    if (
      guns.length !== 1 ||
      guns[0].isRearMounted !== false ||
      guns[0].style !== style
    )
      return;
  }
  const high = stripMesh(studio, G.Upper),
    low = stripMesh(board, G.Upper);
  const result = new Map<IRemoval, { studio: IRemoval; board: IRemoval }>();
  let first: IBarrelAxis | undefined;
  for (const arm of batteryArms) {
    const linked = [...pairs].filter(
      ([b, a]) => b.location === arm && a.location === arm,
    );
    if (linked.length !== 1) return;
    const [[b, a]] = linked;
    if (a.axis || a.supportAxis) return;
    const fine = observe(high, a, galleryBounds(studio).height);
    if (!fine) return;
    const coarse = observe(low, b, galleryBounds(board).height, fine.axis);
    if (
      !coarse ||
      axialCounterpart(high, low, fine.part, fine.axis.frame, fine.axis.width)
        ?.id !== coarse.part.id
    )
      return;
    if (first && !mirroredBarrelAxesAgree(first, fine.axis)) return;
    first = fine.axis;
    const fit = (
      root: IRemoval,
      { axis, part }: NonNullable<ReturnType<typeof observe>>,
    ): IRemoval => ({
      ...root,
      axis,
      center: applyFrame(axis.frame, [0, -axis.reach, 0]),
      sleeveWells: 1,
      stockPiece: { style, shells: [shellWitness(part)] },
    });
    result.set(b, { studio: fit(a, fine), board: fit(b, coarse) });
  }
  return result;
}
