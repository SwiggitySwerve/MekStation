/**
 * A five-gun forearm has a recessed center and four corner bores. The
 * simplified caps can corroborate the shafts after their lips disappear.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { rosterStatus } from './rosters';
import type { IStripMesh } from './stripMesh';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import {
  barrelFaces,
  roundRing,
  seatedBarrel,
  type IBarrelAxis,
} from './barrelAxis';
import { barrelAxesAgree } from './barrels';
import { section } from './barrelSections';
import { shoulderPlane } from './forearmLaserProfile';
import { profile } from './stripArmBore';
import { frontFace, supported } from './stripCandidates';
import { galleryBounds, stripMesh } from './stripMesh';

export function sleeve(
  mesh: IStripMesh,
  r: IRemoval,
  height: number,
): ReturnType<typeof supported> {
  if (r.kind !== 'shell' || r.openings || r.rear || !r.reach) return;
  const [x, y, z] = r.center;
  const shells = mesh.shells.filter(
    (s) =>
      s.triangles.length === r.removedTriangles &&
      Math.abs((s.lo[0] + s.hi[0]) / 2 - x) < r.width * 1e-5 &&
      Math.abs((s.lo[2] + s.hi[2]) / 2 - z) < r.width * 1e-5 &&
      Math.abs(s.hi[1] - y - r.reach!) < r.width * 1e-5,
  );
  if (shells.length !== 1) return;
  const [{ lo, hi, id }] = shells;
  const candidate = supported(
    mesh,
    { kind: 'shell', lo, hi, shell: id },
    1,
    height,
    true,
  );
  if (
    !candidate ||
    candidate.support === undefined ||
    Math.abs(candidate.center[1] - y) > r.width * 1e-5 ||
    frontFace(mesh, undefined, x, z, 1).shell !== id
  )
    return;
  return candidate;
}

function observe(
  studio: IStripMesh,
  board: IStripMesh,
  high: IRemoval,
  low: IRemoval,
  studioHeight: number,
  boardHeight: number,
) {
  const axis = high.axis;
  const a = sleeve(studio, high, studioHeight),
    b = sleeve(board, low, boardHeight);
  if (!axis || !a || !b) return;
  const bore = profile(studio, a, axis);
  if (
    !(bore.center > 0.1 && bore.center < 0.2) ||
    bore.rim.some((v) => !(v < 0.04))
  )
    return;
  const faces = barrelFaces(board, b, 1);
  const points = [...new Set(faces.flat())];
  const ring = points.filter((p) => b.hi[1] - p.y < b.width * 0.1);
  if (ring.length < 4) return;
  return {
    high,
    low,
    a,
    b,
    axis,
    faces,
    points,
    ring,
    lip: bore.center * Math.min(axis.width, axis.height),
  };
}
type Observation = NonNullable<ReturnType<typeof observe>>;

/** Use one common plane for all five caps, including the reduced caps with
 * only four vertices. Check each circle independently and require its far
 * end to remain coaxial. Only a measured studio recess can restore the lip. */
function register(
  mesh: IStripMesh,
  o: Observation,
  plane: NonNullable<ReturnType<typeof shoulderPlane>>,
  scale: number,
) {
  const { n: forward, d } = plane;
  const { points, ring, faces, b, axis, lip } = o;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const projected = (p: Vector3) => new Vector3(p.dot(right), 0, p.dot(up));
  const circle = roundRing(ring.map(projected), Math.PI * 0.85);
  if (!circle) return;
  const { radius } = circle;
  const diameter = radius * 2;
  const start = points.reduce((m, p) => Math.min(m, p.dot(forward)), Infinity);
  const back = points.filter((p) => p.dot(forward) - start < radius * 0.01);
  const distance = (p: Vector3) => circle.distance(projected(p));
  if (
    d - start < diameter * 4 ||
    points.some((p) => distance(p) > radius * 1.01) ||
    back.filter((p) => Math.abs(distance(p) - radius) < radius * 0.01).length <
      3
  )
    return;
  const middle = forward
    .clone()
    .multiplyScalar(d)
    .addScaledVector(right, circle.x)
    .addScaledVector(up, circle.z);
  const observed = seatedBarrel(
    mesh,
    b,
    faces,
    { forward, up, right, middle, width: diameter, height: diameter },
    middle.clone().addScaledVector(forward, lip * scale),
  );
  if (!observed) return;
  // Recast against the simplified armor. Its seat may have moved forward
  // even when both meshes agree on the shaft, the cap and the muzzle.
  const origin = new Vector3(...axis.frame.origin).multiplyScalar(scale);
  const aim = new Vector3(...axis.frame.forward);
  const vertical = new Vector3(...axis.frame.up);
  const adjusted = seatedBarrel(
    mesh,
    b,
    faces,
    {
      middle: origin,
      forward: aim,
      up: vertical,
      right: aim.clone().cross(vertical),
      width: axis.width * scale,
      height: axis.height * scale,
    },
    origin,
  );
  if (adjusted && barrelAxesAgree(adjusted, observed)) return adjusted;
}

/** Require all four distinct corners around a center bore. The diagonal
 * offers the most clearance when a variant occupies only two of the five
 * seats. This order does not move a stock contact. */
function diagonal(bank: Observation[]) {
  const tips = bank.map((o) => new Vector3(...o.axis.frame.origin));
  const center = tips
    .reduce((sum, v) => sum.add(v), new Vector3())
    .divideScalar(tips.length);
  const width = bank[0].axis.width;
  const cells = new Map<number, Observation>();
  for (const [i, tip] of tips.entries()) {
    const { x, z } = tip.clone().sub(center).divideScalar(width);
    const slot =
      Math.hypot(x, z) < 0.05
        ? 0
        : Math.abs(Math.abs(x) - 0.9) < 0.1 && Math.abs(Math.abs(z) - 0.9) < 0.1
          ? (x > 0 ? 1 : 2) + (z > 0 ? 0 : 2)
          : undefined;
    if (slot === undefined || cells.has(slot)) return;
    cells.set(slot, bank[i]);
  }
  return { first: cells.get(1)!, second: cells.get(4)! };
}

interface ICannonFit {
  readonly studio: IRemoval;
  readonly board: IRemoval;
}

export function pairedLightCannons(
  studio: IStripResult['surfaces'],
  board: IStripResult['surfaces'],
  pairs: ReadonlyMap<IRemoval, IRemoval>,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): ReadonlyMap<IRemoval, ICannonFit> | undefined {
  if (status.issues || geometry.configuration !== C.BIPED || geometry.rigid)
    return;
  const guns = status.weapons.filter((m) => m.style === 'ppc.light.s1');
  const side = guns[0]?.location;
  if (
    guns.length !== 5 ||
    (side !== L.LEFT_ARM && side !== L.RIGHT_ARM) ||
    guns.some((m) => m.location !== side || m.isRearMounted !== false) ||
    status.weapons.filter((m) => m.location === side).length !== 5
  )
    return;
  const linked = [...pairs].filter(
    ([lo, hi]) => lo.location === side && hi.location === side,
  );
  if (linked.length !== 5) return;
  const studioHeight = galleryBounds(studio).height,
    boardHeight = galleryBounds(board).height;
  const scale = boardHeight / studioHeight;
  if (!(Math.abs(scale - 1) < 0.01)) return;
  const high = stripMesh(studio, G.Upper),
    low = stripMesh(board, G.Upper);
  const bank = linked.map(([b, a]) =>
    observe(high, low, a, b, studioHeight, boardHeight),
  );
  if (!bank.every((o) => !!o)) return;
  const [lead] = bank;
  if (
    bank.some(
      (o) =>
        o.a.support !== lead.a.support ||
        o.b.support !== lead.b.support ||
        Math.abs(o.axis.width / lead.axis.width - 1) > 0.025 ||
        Math.abs(o.axis.reach / lead.axis.reach - 1) > 0.01,
    )
  )
    return;
  const plane = shoulderPlane(
    bank.flatMap((o) => o.ring),
    new Vector3(...lead.axis.frame.forward),
    lead.axis.width,
  );
  const order = diagonal(bank);
  if (!plane || !order) return;
  const result = new Map<IRemoval, ICannonFit>();
  for (const o of bank) {
    const boardAxis = register(low, o, plane, scale);
    if (!boardAxis) return;
    const rank = o === order.first ? 1 : o === order.second ? 2 : undefined;
    const fit = (root: IRemoval, axis: IBarrelAxis): IRemoval => ({
      ...root,
      axis,
      center: applyFrame(axis.frame, [0, -axis.reach, 0]),
      ...(rank ? { stockSocketOrder: rank } : {}),
    });
    result.set(o.low, {
      studio: fit(o.high, o.axis),
      board: fit(o.low, boardAxis),
    });
  }
  return result;
}

/** The opposite Gauss rifle has a short lip in a much longer sleeve.
 * Simplification can collapse the ring into just two leading vertices.
 * Require both of those vertices at the measured lip, and corroborate
 * the shaft at the face, collar and inside the arm before reusing its
 * direction. Recast the contact on this mesh's own backing plate. */
export function pairedCannonArms(
  ...input: Parameters<typeof pairedLightCannons>
): ReturnType<typeof pairedLightCannons> {
  const bank = pairedLightCannons(...input);
  if (!bank) return;
  const [studio, board, pairs, , status] = input;
  const other = [...pairs].filter(([b]) => !bank.has(b));
  if (other.length !== 1) return bank;
  const [[lo, hi]] = other;
  const guns = status.weapons.filter((w) => w.location === hi.location);
  const axis = hi.axis;
  if (
    !axis ||
    lo.axis ||
    lo.supportAxis ||
    hi.kind !== 'shell' ||
    hi.rear ||
    (hi.location !== L.LEFT_ARM && hi.location !== L.RIGHT_ARM) ||
    guns.length !== 1 ||
    guns[0].style !== 'gauss.s2' ||
    guns[0].isRearMounted !== false
  )
    return bank;
  const height = galleryBounds(board).height;
  const scale = height / galleryBounds(studio).height;
  const mesh = stripMesh(board, G.Upper);
  const body = sleeve(mesh, lo, height);
  if (!body) return bank;
  const faces = barrelFaces(mesh, body, 1);
  const forward = new Vector3(...axis.frame.forward);
  const up = new Vector3(...axis.frame.up);
  const right = forward.clone().cross(up);
  const middle = new Vector3(...axis.frame.origin).multiplyScalar(scale);
  const width = axis.width * scale,
    rise = axis.height * scale;
  const front = middle.dot(forward);
  const points = [...new Set(faces.flat())];
  const lip = points.filter((p) => front - p.dot(forward) < rise * 0.025);
  if (
    lip.length < 2 ||
    lip.some(
      (p) =>
        Math.abs(front - p.dot(forward)) > rise * 0.025 ||
        p.distanceTo(middle) > rise * 0.35,
    ) ||
    !lip.some((p) => p.distanceTo(lip[0]) > rise * 0.3)
  )
    return bank;
  for (const fraction of [0.2, 0.9, 2]) {
    const cut = section(
      faces,
      forward,
      front - fraction * axis.reach * scale,
      right,
      up,
    );
    if (
      !cut ||
      Math.abs(cut.width - width) > width * 0.2 ||
      Math.abs(cut.height - rise) > rise * 0.1 ||
      Math.hypot(cut.x - middle.dot(right), cut.z - middle.dot(up)) >
        rise * 0.09
    )
      return bank;
  }
  const observed = seatedBarrel(
    mesh,
    body,
    faces,
    { forward, up, right, middle, width, height: rise },
    middle,
  );
  if (!observed || Math.abs(observed.reach - axis.reach * scale) > rise * 0.1)
    return bank;
  const measured = (r: IRemoval, fit: IBarrelAxis) => ({
    ...r,
    axis: fit,
    center: applyFrame(fit.frame, [0, -fit.reach, 0]),
  });
  return new Map(bank).set(lo, {
    studio: measured(hi, axis),
    board: measured(lo, observed),
  });
}
