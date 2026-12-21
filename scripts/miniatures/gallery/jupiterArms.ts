/**
 * Two rolled Ultra AC/10 tubes share each Jupiter forearm casting. The
 * reduced mesh loses most of the recess and moves its backing plate.
 * Recover roll from the two complete floors, then require both reduced
 * front caps and each actual support, including the one below each bore.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Ray, Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IStockShellFit, IStockShellPair } from './stockShellPairs';
import type { IRemoval } from './types';
import type { pairedVentedCannons } from './ventedCannons';

import { batteryArms } from './armBatteryProof';
import {
  barrelFaces,
  boreProbe,
  firstHit,
  roundRing,
  seatedBarrel,
  section,
} from './barrelAxis';
import { barrelAxesAgree, mirroredBarrelAxesAgree } from './barrels';
import { shoulderPlane } from './forearmLaserProfile';
import { sleeve } from './lightCannons';
import { galleryBounds, stripMesh, type IStripMesh } from './stripMesh';
import { shellWitness } from './stripShellGeometry';

const style = 'autocannon.ultra.s2.r10';
const y = new Vector3(0, 1, 0);
const angles = Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6);

function observe(mesh: IStripMesh, root: IRemoval, height: number) {
  if (root.stockPiece || root.sleeveWells || root.capTriangles) return;
  const c = sleeve(mesh, root, height);
  if (!c || c.support === undefined || c.hi[1] - c.lo[1] < 4 * c.width) return;
  const faces = barrelFaces(mesh, c, 1);
  const pad = barrelFaces(mesh, { kind: 'shell', shell: c.support }, 1);
  const points = [...new Set(faces.flat())];
  const radius = 0.32 * c.width;
  const hits = angles.map((t) => {
    const p = new Vector3(
      c.center[0] + Math.cos(t) * radius,
      c.hi[1],
      c.center[2] + Math.sin(t) * radius,
    );
    return p.addScaledVector(y, -firstHit(new Ray(p, y.clone().negate()), pad));
  });
  if (!hits.every((p) => Number.isFinite(p.y))) return;
  const plane = shoulderPlane(hits, y, 2 * radius);
  if (!plane) return;
  const { n } = plane;
  const front = points.reduce((max, p) => Math.max(max, n.dot(p)), -Infinity);
  const depth = (p: Vector3) => front - n.dot(p);
  const rim = points.filter((p) => depth(p) < 0.0001 * c.width);
  const cap = shoulderPlane(rim, n, 2 * radius);
  if (!cap || cap.n.distanceTo(n) > 0.001) return;
  const floor = points.filter(
    (p) => depth(p) > 0.1 * c.width && depth(p) < 0.15 * c.width,
  );
  return { mesh, root, c, faces, pad, plane, front, rim, floor };
}
type Print = NonNullable<ReturnType<typeof observe>>;

/** Two independent flat floors and annular lips distinguish these tubes
 * from two unrelated highlights on a long asymmetric cover. */
function bores(o: Print) {
  const {
    c,
    faces,
    front,
    plane: { n: forward },
  } = o;
  const up = new Vector3(0, 0, 1).projectOnPlane(forward).normalize();
  const right = forward.clone().cross(up);
  const mouths = [];
  for (const sign of [-1, 1]) {
    const side = (p: Vector3) => sign * (p.x - c.center[0]) > 0;
    const floor = o.floor.filter(side);
    if (floor.length < 6) return;
    const circle = roundRing(
      floor.map((p) => new Vector3(p.dot(right), 0, p.dot(up))),
      Math.PI * 0.6,
    );
    if (!circle) return;
    const { x, z, radius } = circle;
    const tip = forward
      .clone()
      .multiplyScalar(front)
      .addScaledVector(right, x)
      .addScaledVector(up, z);
    const probe = boreProbe(
      faces,
      { forward, right, up, width: radius, height: radius },
      tip,
    );
    const depth = probe(0, 0);
    if (
      !(depth > 0.65 * radius && depth < 0.85 * radius) ||
      floor.some(
        (p) => Math.abs(front - p.dot(forward) - depth) > radius * 0.001,
      )
    )
      return;
    for (const t of angles) {
      const hit = (r: number) => probe(r * Math.cos(t), r * Math.sin(t));
      if (
        Math.abs(hit(0.7) - depth) > radius * 0.005 ||
        Math.abs(hit(1.1)) > radius * 0.01
      )
        return;
    }
    const rim = o.rim
      .filter(side)
      .map((p) => p.distanceTo(tip))
      .sort((a, b) => a - b);
    const outer = rim[Math.floor(rim.length / 2)];
    if (
      rim.length < 6 ||
      outer < radius * 1.2 ||
      outer > radius * 1.3 ||
      rim.some((d) => Math.abs(d - outer) > outer * 0.05)
    )
      return;
    mouths.push({ tip, radius, outer });
  }
  const [a, b] = mouths;
  const spacing = a.tip.distanceTo(b.tip);
  if (
    Math.abs(a.radius - b.radius) > a.radius * 0.01 ||
    Math.abs(a.outer - b.outer) > a.outer * 0.01 ||
    spacing < 2.1 * a.outer ||
    spacing > 2.3 * a.outer
  )
    return;
  const middle = a.tip.clone().lerp(b.tip, 0.5);
  const across = b.tip.clone().sub(a.tip).normalize();
  const vertical = across.clone().cross(forward).normalize();
  if (across.x < 0.9 || Math.abs(across.z) < 0.2) return;
  return { mouths, spacing, middle, forward, right: across, up: vertical };
}
type Bores = NonNullable<ReturnType<typeof bores>>;

/** At least one reduced cap must still determine a circle independently.
 * The other needs a distinct chord with both ends on the matching lip.
 * The remaining floor vertices must still be inside the corresponding rim. */
function reducedCaps(o: Print, b: Bores) {
  const { forward, middle, right, up, spacing } = b;
  if (
    o.plane.n.distanceTo(forward) > 0.001 ||
    Math.abs(o.front - middle.dot(o.plane.n)) > spacing * 0.001 ||
    !o.floor.length
  )
    return false;
  let complete = 0;
  for (const { tip, outer } of b.mouths) {
    const sign = tip.clone().sub(middle).dot(right);
    const cap = o.rim.filter(
      (p) => p.clone().sub(middle).dot(right) * sign > 0,
    );
    if (
      cap.length < 2 ||
      cap.some((p) => Math.abs(p.distanceTo(tip) - outer) > outer * 0.01) ||
      !cap.some((p) => p.distanceTo(cap[0]) > 0.6 * outer)
    )
      return false;
    const ring = roundRing(
      cap.map((p) => new Vector3(p.dot(right), 0, p.dot(up))),
      Math.PI * 0.9,
    );
    if (
      ring &&
      Math.hypot(ring.x - tip.dot(right), ring.z - tip.dot(up)) <
        outer * 0.01 &&
      Math.abs(ring.radius - outer) < outer * 0.01
    )
      complete++;
  }
  return (
    complete > 0 &&
    o.floor.every((p) =>
      b.mouths.some(({ tip, radius }) => {
        const offset = p.clone().sub(tip);
        return (
          Math.abs(offset.dot(forward) + 0.75 * radius) < 0.01 * radius &&
          Math.abs(offset.projectOnPlane(forward).length() - radius) <
            0.01 * radius
        );
      }),
    )
  );
}

function fit(
  o: Print,
  b: Bores,
  reference?: NonNullable<IRemoval['axis']>,
): IStockShellFit | undefined {
  const { mesh, c, faces, root, plane, pad } = o;
  const { middle, forward, right, up, spacing, mouths } = b;
  const slice = (t: number) =>
    section(faces, forward, middle.dot(forward) - t * spacing, right, up);
  const back = slice(1.5);
  if (!back) return;
  for (const s of [slice(0.7), back, slice(3)]) {
    if (
      !s ||
      Math.abs(s.width - 2 * spacing) > 0.12 * spacing ||
      Math.abs(s.height - spacing) > 0.14 * spacing ||
      Math.hypot(s.x - middle.dot(right), s.z - middle.dot(up)) > 0.06 * spacing
    )
      return;
  }
  const cast = (width: number, height: number) =>
    seatedBarrel(
      mesh,
      c,
      faces,
      { middle, forward, right, up, width, height },
      middle,
    );
  const observed = cast(back.width, back.height);
  const axis = reference ? cast(reference.width, reference.height) : observed;
  if (
    !observed ||
    !axis ||
    !barrelAxesAgree(observed, axis) ||
    (reference && Math.abs(axis.reach - reference.reach) > 0.2 * spacing) ||
    Math.abs(axis.reach - (o.front - plane.d)) > 0.001 * spacing ||
    mouths.some(
      ({ tip }) =>
        Math.abs(
          firstHit(new Ray(tip, forward.clone().negate()), pad) - axis.reach,
        ) >
        0.001 * spacing,
    )
  )
    return;
  return {
    ...root,
    center: applyFrame(axis.frame, [0, -axis.reach, 0]),
    axis,
    stockPiece: { style, shells: [shellWitness(mesh.shells[c.shell])] },
    sleeveWells: mouths.length,
    measuredMouths: mouths.map(({ tip, radius }) => ({
      origin: tip.toArray(),
      direction: axis.frame.forward,
      radius,
    })),
  };
}

export function pairedJupiterArms(
  ...input: Parameters<typeof pairedVentedCannons>
): ReadonlyMap<IRemoval, IStockShellPair> | undefined {
  const [studio, board, pairs, geometry, status] = input;
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  const high = stripMesh(studio, G.Upper),
    low = stripMesh(board, G.Upper);
  const result = new Map<IRemoval, IStockShellPair>();
  for (const location of batteryArms) {
    const guns = status.weapons.filter((w) => w.location === location);
    const linked = [...pairs].filter(
      ([b, a]) => b.location === location && a.location === location,
    );
    if (
      guns.length !== 1 ||
      guns[0].style !== style ||
      guns[0].isRearMounted !== false ||
      linked.length !== 1
    )
      return;
    const [[b, a]] = linked;
    const detailed = observe(high, a, galleryBounds(studio).height);
    const reduced = observe(low, b, galleryBounds(board).height);
    if (!detailed || !reduced) return;
    const measured = bores(detailed);
    if (!measured || !reducedCaps(reduced, measured)) return;
    const first = fit(detailed, measured);
    if (!first?.axis) return;
    const second = fit(reduced, measured, first.axis);
    if (!second?.axis) return;
    result.set(b, { studio: first, board: second });
  }
  const [left, right] = result.values();
  if (
    mirroredBarrelAxesAgree(left.studio.axis!, right.studio.axis!) &&
    mirroredBarrelAxesAgree(left.board.axis!, right.board.axis!)
  )
    return result;
}
