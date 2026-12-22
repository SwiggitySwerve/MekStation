/**
 * The unlabelled Archer has a drilled hexagonal sleeve beside each fist.
 * Its blind bore runs through the projecting housing into the wrist. Cut
 * at the shoulder, but seat the replacement against the retained floor.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { Vector3 } from 'three';

import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import {
  loopArea,
  planeFrame,
} from '@/components/gameplay/miniatureHierarchy/planarClip';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { IArmStrips } from './armBatteryProof';
import type { rosterStatus } from './rosters';
import type { IWellGraph } from './stripWellsPatch';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { trimProtrusion } from '../mounts/trim';
import { isTrimError, TrimBoxFrame } from '../mounts/trimTypes';
import { capArcherArms, type IArcherLug } from './archerArmCaps';
import { batteryArms, confirmedArmStrips } from './armBatteryProof';
import { boreProbe, roundRing, type Face } from './barrelAxis';
import { mirroredBarrelAxesAgree } from './barrels';
import { galleryCutPlan } from './cuts';
import { shoulderPlane } from './forearmLaserProfile';
import { removalShortfall } from './stripCandidates';
import { galleryBounds, StripEdits, stripMesh } from './stripMesh';
import { LIP_TOLERANCE, plates, wellGraph, wellPockets } from './stripWells';
import { diskRim } from './stripWellsPatch';

type Panels = ReturnType<typeof plates>;
interface IArcherStrips extends IArmStrips {
  readonly studio: ReturnType<typeof galleryCutPlan>;
  readonly board: ReturnType<typeof galleryCutPlan>;
}
const missing = (location: L) =>
  removalShortfall({ location, rear: false }, 0, 1);
const vertical = new Vector3(0, 0, 1);

/** A deep gun bore can exceed the depth of a launcher well. Demand one
 * intact blind disk, its separate six-sided rim and a flat circular floor. */
function observe(
  graph: IWellGraph,
  panels: Panels,
  height: number,
  sign: number,
) {
  const { mesh, points, incident } = graph;
  const ids = (f: number) => [
    mesh.indices[3 * f],
    mesh.indices[3 * f + 1],
    mesh.indices[3 * f + 2],
  ];
  const tol = height * LIP_TOLERANCE;
  const outward = points.reduce((m, p) => Math.max(m, sign * p.x), 0);
  const candidates = panels.filter(
    (p) =>
      sign * p.normal.x > 0.1 &&
      p.normal.z < 0 &&
      p.normal.y > 0.8 &&
      p.faces.every(
        (f) =>
          mesh.materialByTriangle[f] === M.Weapon &&
          ids(f).every((i) => sign * points[i].x > outward * 0.9),
      ),
  );
  // The normal bins can split one lip. Accept only a single physical plane.
  const [lip] = candidates.sort((a, b) => b.area - a.area);
  if (
    !lip ||
    candidates.some(
      (p) =>
        p.shell !== lip.shell ||
        p.faces.some((f) =>
          ids(f).some((i) => Math.abs(points[i].dot(lip.normal) - lip.d) > tol),
        ),
    )
  )
    return;
  const basis = planeFrame([0, 0, 0], lip.normal.toArray()),
    u = new Vector3(...basis.u),
    v = new Vector3(...basis.v);
  const well = wellPockets(graph, lip, height, 1, tol, (data, p, w) => {
    const rim = diskRim(data, p, w.faces, tol);
    if (!rim || rim.length < 6) return;
    const area = loopArea(rim, (i) => [points[i].dot(u), points[i].dot(v)]);
    if (area > 0) return { rim, area };
  })?.[0];
  if (!well) return;
  const disk = new Set(well.faces),
    rim = new Set<number>();
  for (const i of well.rim)
    for (const f of incident[i]) {
      if (
        mesh.materialByTriangle[f] === M.Weapon &&
        ids(f).every((j) => Math.abs(points[j].dot(lip.normal) - lip.d) < tol)
      ) {
        disk.add(f);
        rim.add(f);
      }
    }
  const outside = diskRim(graph, lip, disk, tol);
  if (!outside || outside.length !== 6) return;
  const corners = outside.map((i) => points[i]);
  const plane = shoulderPlane(corners, lip.normal, height * 0.035);
  if (!plane) return;
  const { n, d } = plane;
  const z = vertical.clone().projectOnPlane(n).normalize(),
    x = n.clone().cross(z);
  const inner = well.rim.map((i) => points[i]);
  if (inner.some((p) => Math.abs(n.dot(p) - d) > tol)) return;
  const circle = roundRing(
    inner.map((p) => new Vector3(p.dot(x), 0, p.dot(z))),
    Math.PI * 0.85,
  );
  if (
    !circle ||
    well.depth < 4.5 * circle.radius ||
    well.depth > 5.5 * circle.radius
  )
    return;
  const tip = n
    .clone()
    .multiplyScalar(d)
    .addScaledVector(x, circle.x)
    .addScaledVector(z, circle.z);
  // The long flat edge next to the hand keys the roll. A round hole alone
  // cannot distinguish a rotated housing from a tilted one.
  const edge = corners
    .filter((p) => sign * (p.dot(x) - circle.x) < -1.3 * circle.radius)
    .sort((a, b) => a.z - b.z);
  if (edge.length !== 2) return;
  const up = edge[1].clone().sub(edge[0]).projectOnPlane(n).normalize();
  if (up.z < 0.9) return;
  const right = n.clone().cross(up);
  const range = (axis: Vector3) => {
    const values = corners.map((p) => p.dot(axis) - tip.dot(axis));
    return [Math.min(...values), Math.max(...values)] as const;
  };
  const [left, r] = range(right),
    [lo, hi] = range(up);
  const width = r - left,
    span = hi - lo;
  if (
    Math.abs(width - 4 * circle.radius) > 0.3 * circle.radius ||
    span < 1.15 * width ||
    span > 1.3 * width
  )
    return;
  const faces = [...disk].map((f): Face => {
    const [a, b, c] = ids(f);
    return [points[a], points[b], points[c]];
  });
  const ray = boreProbe(
    faces,
    { forward: n, right, up, width: circle.radius, height: circle.radius },
    tip,
  );
  const reach = ray(0, 0);
  if (!Number.isFinite(reach) || Math.abs(reach - well.depth) > tol) return;
  for (const [dx, dz] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]) {
    if (
      !(
        Math.abs(ray(dx * 0.5, dz * 0.5) - reach) < tol &&
        Math.abs(ray(dx * 1.2, dz * 1.2)) < tol
      )
    )
      return;
  }
  const backs = panels.filter(
    (p) =>
      p.shell === lip.shell &&
      p.normal.distanceTo(n) < 0.002 &&
      p.faces.some((f) => mesh.materialByTriangle[f] === M.Armor) &&
      p.faces.every((f) =>
        ids(f).every((i) => {
          const depth = d - points[i].dot(n);
          return (
            depth > 0.7 * reach &&
            depth < 0.8 * reach &&
            points[i].distanceTo(tip) < 2 * reach
          );
        }),
      ),
  );
  if (backs.length !== 1) return;
  const shoulder = [...new Set(backs[0].faces.flatMap(ids))].map(
    (i) => d - points[i].dot(n),
  );
  if (Math.max(...shoulder) - Math.min(...shoulder) > tol) return;
  const depth = shoulder.reduce((a, b) => a + b, 0) / shoulder.length;
  const frame = {
    origin: tip.toArray(),
    forward: n.toArray(),
    up: up.toArray(),
    scale: 1,
  };
  const axis = { frame, width, height: span, reach };
  const point = applyFrame(frame, [0, -depth, 0]);
  const { u: across, v: along } = planeFrame(point, frame.forward);
  const [a, b] = range(new Vector3(...across)),
    [c, e] = range(new Vector3(...along));
  const box = {
    frame: TrimBoxFrame.Plane,
    lo: [a - tol, c - tol, -tol] as const,
    hi: [b + tol, e + tol, depth + tol] as const,
  };
  const cut = {
    shell: lip.shell,
    plane: { point, normal: frame.forward },
    box,
  };
  return { axis, cut, rim };
}

function stripArms(
  strip: IStripResult,
): { strip: IStripResult; lugs: readonly IArcherLug[] } | undefined {
  const { height } = galleryBounds(strip.surfaces);
  const mesh = stripMesh(strip.surfaces, G.Upper),
    graph = wellGraph(mesh),
    panels = plates(graph, 1, height);
  const edits = new StripEdits(mesh),
    roots: IRemoval[] = [],
    lugs: IArcherLug[] = [];
  for (const location of batteryArms) {
    const gun = observe(
      graph,
      panels,
      height,
      location === L.LEFT_ARM ? -1 : 1,
    );
    if (!gun) return;
    const { axis, cut, rim } = gun;
    const { width, height: span, reach, frame } = axis;
    try {
      const result = trimProtrusion(mesh, cut);
      const [cap] = result.caps;
      if (
        result.caps.length !== 1 ||
        cap.loops !== 2 ||
        result.pieces.filter((p) => p.removed).length !== 1 ||
        cap.area < 0.45 * width * span ||
        cap.area > 0.6 * width * span ||
        [...rim].some((f) => !result.removed.includes(f)) ||
        !edits.trim(result)
      )
        return;
      lugs.push({ location, ...cut.plane, width });
      roots.push({
        location,
        rear: false,
        kind: 'trim',
        center: applyFrame(frame, [0, -reach, 0]),
        width,
        height: span,
        reach,
        axis,
        removedTriangles: result.removed.length + result.clipped.length,
        capTriangles: result.capTriangles,
      });
    } catch (e) {
      if (isTrimError(e)) return;
      throw e;
    }
  }
  if (!mirroredBarrelAxesAgree(roots[0].axis!, roots[1].axis!)) return;
  const surfaces = edits.apply(strip.surfaces);
  if (stripMesh(surfaces, G.Upper).shells.length !== mesh.shells.length) return;
  const stripped = {
    ...strip,
    surfaces,
    removals: [...strip.removals, ...roots],
    warnings: strip.warnings.filter(
      (w) => !batteryArms.some((a) => w === missing(a)),
    ),
  };
  return { strip: stripped, lugs };
}

export function pairedArcherArmLasers(
  base: IArmStrips,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
): IArcherStrips | undefined {
  if (geometry.rigid || geometry.configuration !== C.BIPED || status.issues)
    return;
  for (const arm of batteryArms) {
    const guns = status.weapons.filter((w) => w.location === arm);
    if (
      guns.length !== 1 ||
      guns[0].style !== 'laser.s2' ||
      guns[0].isRearMounted !== false ||
      [base.high, base.low].some(
        (s) =>
          !s.warnings.includes(missing(arm)) ||
          s.removals.some((r) => r.location === arm),
      )
    )
      return;
  }
  const studio = stripArms(base.high),
    board = studio && stripArms(base.low);
  if (
    !studio ||
    !board ||
    !confirmedArmStrips(studio.strip, board.strip, [1, 1])
  )
    return;
  const high = capArcherArms(studio.strip, studio.lugs),
    low = high && capArcherArms(board.strip, board.lugs);
  // Both strips are confirmed. A quiet return would let another strip, or
  // the bare base, take the place of the whole arm correction.
  if (!high || !low)
    throw Error('Archer arm caps: a confirmed stripped lug does not close');
  // The two sleeves set this print's full width. Keep the old section
  // planes so removing them cannot move a shoulder or a neighboring seat.
  return {
    high,
    low,
    studio: galleryCutPlan(base.high.surfaces, geometry),
    board: galleryCutPlan(base.low.surfaces, geometry),
  };
}
